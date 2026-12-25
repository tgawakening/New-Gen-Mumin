import { createHash } from "node:crypto";
import type { StudentReportData } from "./model";
import type { ReportPrintFile } from "./packs";

// Increment when report rendering or print pack formatting changes.
const reportEdition = "2026-12-25-print-observations-and-complete-reviews-v5";
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,stable(item)]));
  return value;
}
export function reportRevision(draft: StudentReportData, files: ReportPrintFile[]): string {
  return createHash("sha256").update(JSON.stringify(stable({reportEdition,draft,files}))).digest("hex");
}
export function reviewDecision(value: unknown, notes: string, acknowledged: boolean) {
  if (notes.length > 3000) return false;
  return value === "APPROVED" ? acknowledged : value === "CHANGES_REQUESTED" && notes.trim().length > 0;
}
