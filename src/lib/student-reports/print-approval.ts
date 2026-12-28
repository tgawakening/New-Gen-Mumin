import { createHash } from "node:crypto";
import type { StudentReportData } from "./model";
import type { ReportPrintFile } from "./packs";

export const MAX_PRINT_LEARNERS = 12;
export const MAX_DISPATCH_BYTES = 2 * 1024 * 1024;

export function printSelection(values: unknown[]): string[] | null {
  if (!values.length || values.length > MAX_PRINT_LEARNERS ||
    values.some(value => typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(value))) return null;
  const ids = values as string[];
  return new Set(ids).size === ids.length ? ids : null;
}

export type ReviewerDecision = { userId: string; decision: string | null; revision?: string };
type Readiness = {
  draft: StudentReportData;
  files: ReportPrintFile[];
  requiredPacks: string[];
  coverageConflicts: string[];
  complete: boolean;
  reviewers: ReviewerDecision[];
  revision: string;
};

export function printReadiness(input: Readiness) {
  const {draft, files, requiredPacks, coverageConflicts, complete, reviewers, revision} = input;
  const blockers: string[] = [], exceptions: string[] = [];
  if (draft.mode !== "student" || !draft.student.id || !draft.enrolledDepartments?.length) blockers.push("No eligible student report.");
  if (coverageConflicts.length) blockers.push("Resolve conflicting teacher assignments: " + coverageConflicts.join(", ") + ".");
  if (draft.enrolledDepartments?.includes("arabic") && (!draft.arabicPack || (draft.arabicPack === "badee" && !draft.arabicLevel))) blockers.push("Confirm the Arabic teacher and class level in saved report settings.");
  const missing = requiredPacks.filter(key => !files.some(file=>file.packKey===key));
  if (missing.length) blockers.push("Upload the missing departmental PDFs: " + missing.join(", ") + ".");
  if (reviewers.some(reviewer=>reviewer.decision==="CHANGES_REQUESTED")) blockers.push("An active faculty reviewer has requested changes to this version. Resolve their review before printing.");
  if (!complete) exceptions.push("Some departmental questionnaires are missing. Only submitted responses appear.");
  const approved = reviewers.filter(reviewer=>reviewer.decision==="APPROVED").length;
  if (approved < reviewers.length || !reviewers.length) exceptions.push("Current faculty approval is incomplete. Explicit administrator approval is required.");
  // Bind the final confirmation to the exact version and the current reviewer
  // set/decisions. A grant or review change invalidates a previously opened form.
  const token = createHash("sha256").update(JSON.stringify({
    revision, reviewers: [...reviewers].sort((a,b)=>a.userId.localeCompare(b.userId)),
    blockers, exceptions,
  })).digest("hex");
  return {blockers, exceptions, approved, reviewerCount:reviewers.length, token};
}

export function printApprovalAllowed(items: {token:string;blockers:string[];exceptions:string[]}[], tokens: unknown[], confirmed: boolean, acceptedExceptions: boolean) {
  return items.length > 0 && items.length === tokens.length && confirmed &&
    items.every((item,i)=>item.token===tokens[i] && !item.blockers.length &&
      (!item.exceptions.length || acceptedExceptions));
}

export function safePrintName(value: string) {
  return value.normalize("NFKD").replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"").slice(0,80) || "Learner";
}
