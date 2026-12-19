"use server";

import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { adminEvaluationData } from "@/lib/term-evaluations/service";
import { parseEvaluationDeadline } from "@/lib/term-evaluations/reporting";
import { adminEvaluationPath, teacherEvaluationPath } from "@/lib/term-evaluations/questionnaire";

async function requireAdministrator() {
  const session = await getCurrentSession();
  if (session?.user.role !== "ADMIN") redirect("/admin");
  return session.user.id;
}

function done(campaign: string, message: string, returnFilters?: FormData): never {
  const params = new URLSearchParams({ campaign, message });
  if (returnFilters) {
    for (const key of ["view", "teacher", "programme", "class", "student", "status"]) {
      const value = returnFilters.get(key);
      if (typeof value === "string" && value.length > 0 && value.length <= 300) params.set(key, value);
    }
  }
  redirect(adminEvaluationPath + "?" + params);
}

export async function createEvaluationTerm(form: FormData) {
  await requireAdministrator();
  const title = String(form.get("title") ?? "").trim();
  const startDate = parseEvaluationDeadline(String(form.get("start") ?? "") + "T00:00");
  const endDate = parseEvaluationDeadline(String(form.get("end") ?? "") + "T23:59");
  if (!title || title.length > 120 || !startDate || !endDate || startDate > endDate) done("", "Enter a term name and a valid date range.");
  const existing = await db.academicTerm.findFirst({ where: { title, startDate, endDate }, select: { id: true } });
  if (!existing) await db.academicTerm.create({ data: { title, startDate, endDate } });
  done("", "Academic term available. Select it to create a campaign.");
}

export async function saveEvaluationCampaign(form: FormData) {
  await requireAdministrator();
  const termId = String(form.get("termId") ?? "");
  const deadline = parseEvaluationDeadline(String(form.get("deadline") ?? ""));
  const term = await db.academicTerm.findUnique({ where: { id: termId }, select: { id: true } });
  if (!term || !deadline) done("", "Choose an academic term and a valid Pakistan-time target date.");
  const campaign = await db.termEvaluationCampaign.upsert({
    where: { termId }, create: { termId, deadline }, update: { deadline },
  });
  done(campaign.id, "Campaign target date saved.");
}

export async function changeEvaluationCampaign(form: FormData) {
  await requireAdministrator();
  const id = String(form.get("campaign") ?? "");
  const status = form.get("status");
  if (status !== "OPEN" && status !== "CLOSED") done(id, "Invalid campaign status.");
  const result = await db.termEvaluationCampaign.updateMany({
    where: { id }, data: { status },
  });
  done(id, result.count ? status === "OPEN" ? "Campaign published to teachers." : "Campaign closed." : "Campaign unavailable.");
}

export async function reopenEvaluation(form: FormData) {
  const actorUserId = await requireAdministrator();
  const campaignId = String(form.get("campaign") ?? "");
  const id = String(form.get("evaluation") ?? "");
  const found = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM TermEvaluationCampaign WHERE id = ${campaignId} FOR UPDATE`;
    const row = await tx.termEvaluation.findFirst({ where: { id, campaignId, campaign: { status: { not: "DRAFT" } } } });
    if (!row || row.reopened) return Boolean(row);
    await tx.termEvaluation.update({ where: { id }, data: { reopened: true, version: { increment: 1 } } });
    await tx.termEvaluationRevision.create({ data: { evaluationId: id, actorUserId, action: "reopen", snapshot: { status: row.status } } });
    return true;
  });
  done(campaignId, found ? "Evaluation reopened for the assigned teacher." : "Evaluation unavailable.", form);
}

export async function remindEvaluationTeachers(form: FormData) {
  await requireAdministrator();
  const id = String(form.get("campaign") ?? "");
  const report = await adminEvaluationData(id);
  if (!report || report.campaign.status !== "OPEN") done(id, "Publish an open campaign before sending reminders.");
  const href = teacherEvaluationPath + "?campaign=" + encodeURIComponent(id);
  const totals = new Map<string, number>();
  for (const row of report.rows) {
    if (row.eligible && row.status !== "SUBMITTED") totals.set(row.teacherUserId, (totals.get(row.teacherUserId) ?? 0) + 1);
  }
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const count = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM TermEvaluationCampaign WHERE id = ${id} FOR UPDATE`;
    const campaign = await tx.termEvaluationCampaign.findUnique({ where: { id } });
    if (campaign?.status !== "OPEN") return 0;
    const sent = await tx.notification.findMany({ where: { href, createdAt: { gte: since }, userId: { in: [...totals.keys()] } }, select: { userId: true } });
    const seen = new Set(sent.map(row => row.userId));
    const data = [...totals].filter(([userId]) => !seen.has(userId)).map(([userId, pending]) => ({
      userId, href, title: "Term-end evaluations due",
      body: `You have ${pending} outstanding evaluations for ${report.campaign.term.title}.`,
    }));
    return data.length ? (await tx.notification.createMany({ data })).count : 0;
  });
  done(id, `${count} portal reminders sent. Teachers can receive one reminder per campaign every 24 hours.`);
}
