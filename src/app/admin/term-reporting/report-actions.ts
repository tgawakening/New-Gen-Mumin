"use server";

import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadQuizCandidates, loadReportWorkspace } from "@/lib/student-reports/live-data";
import { departments } from "@/lib/student-reports/readiness";

async function administrator() {
  const session = await getCurrentSession();
  if (!session || session.user.role !== "ADMIN" || session.user.status !== "ACTIVE") redirect("/admin");
  return session.user.id;
}
function done(campaign: string, message: string): never {
  redirect("/admin/term-reporting?" + new URLSearchParams({ tab: "student-reports", campaign, message }));
}
export async function saveReportPreparation(form: FormData) {
  const actor = await administrator();
  const id = String(form.get("campaign") || "");
  const workspace = await loadReportWorkspace(id);
  if (!workspace) done(id, "Campaign unavailable.");
  const changes = workspace.settingsLearners.flatMap(student => {
    if (!form.get("learner:" + student.id)) return [];
    const scope = student.original.filter(c => form.getAll("scope:" + student.id).includes(c.department)).map(c => c.department);
    const teacher = String(form.get("arabicTeacher:" + student.id) ?? "");
    const assigned = student.original.find(c => c.department === "arabic")?.assigned;
    const selected = assigned?.find(row => row.teacherId === teacher);
    const level = String(form.get("arabicLevel:" + student.id) ?? "");
    const badee = selected ? selected.teacherName.toLowerCase() === "abdul badee" : !!assigned?.length && assigned.every(row => row.teacherName.toLowerCase() === "abdul badee");
    const data = { scope, arabicTeacherId: selected && scope.includes("arabic") ? selected.teacherId : null,
      arabicLevel: badee && scope.includes("arabic") && (level === "beginner" || level === "advanced") ? level : null,
      excluded: form.has("exclude:" + student.id), updatedByUserId: actor };
    if (!scope.length && !data.excluded) return [];
    return [db.termReportPreparation.upsert({ where: { campaignId_studentId: { campaignId: id, studentId: student.id } },
      create: { campaignId: id, studentId: student.id, ...data }, update: data })];
  });
  await db.$transaction(changes);
  done(id, "Private report preparation settings saved. Enrolments and questionnaires unchanged.");
}
export async function saveReportAssessments(form: FormData) {
  const actor = await administrator();
  const id = String(form.get("campaign") || "");
  const workspace = await loadReportWorkspace(id);
  if (!workspace) done(id, "Campaign unavailable.");
  const requested = new Set(form.getAll("quiz").filter(value => typeof value === "string"));
  const candidates = (await loadQuizCandidates(workspace)).filter(candidate => requested.has(candidate.key));
  if (new Set(candidates.map(candidate => candidate.quizId)).size !== candidates.length) done(id, "Select only one run per assessment.");
  const quizKeys = candidates.map(candidate => candidate.key);
  await db.termReportSettings.upsert({ where: { campaignId: id }, create: { campaignId: id, quizKeys, updatedByUserId: actor }, update: { quizKeys, updatedByUserId: actor } });
  done(id, "Assessment selections saved for private report drafts.");
}
export async function assignFormerLearner(form: FormData) {
  const actor = await administrator();
  const id = String(form.get("campaign") || "");
  const workspace = await loadReportWorkspace(id);
  const student = workspace?.former.find(row => row.id === form.get("student"));
  if (!workspace || !student || workspace.campaign.status !== "OPEN") done(id, "Select a verified former learner in an open campaign.");
  const selected = departments.flatMap(department => {
    if (student.assignments.some(row => row.department === department)) return [];
    const choice = student.choices.find(row => row.department === department && row.teacherId === form.get(department));
    return choice ? [{ campaignId: id, studentId: student.id, department, teacherId: choice.teacherId, programId: choice.programId, createdByUserId: actor }] : [];
  });
  if (!selected.length) done(id, "Choose an eligible teacher for a previously enrolled department.");
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM TermEvaluationCampaign WHERE id = ${id} FOR UPDATE`;
    const campaign = await tx.termEvaluationCampaign.findUnique({ where: { id } });
    if (campaign?.status !== "OPEN") return;
    // Existing grants are immutable in this workflow; reassignment requires
    // explicit administrator review so submitted evaluations remain attributable.
    await tx.termEvaluationHistoricalAssignment.createMany({ data: selected, skipDuplicates: true });
  });
  done(id, "Historical questionnaires assigned. Teachers see them in Term-End Evaluations; no enrolment was restored.");
}
