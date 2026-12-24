"use server";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { facultyReviewAccess, savedReportReviewPack } from "@/lib/student-reports/faculty-review";
import { reviewDecision } from "@/lib/student-reports/review-version";

export async function saveFacultyReview(form:FormData) {
  const session=await getCurrentSession();
  if(session?.user.role!=="TEACHER"||session.user.status!=="ACTIVE")redirect("/auth/login");
  const userId=session.user.id,campaign=String(form.get("campaign")??""),student=String(form.get("student")??"");
  const revision=String(form.get("revision")??""),decision=String(form.get("decision")??""),notes=String(form.get("notes")??"").trim();
  const finish=(message:string):never=>redirect("/teacher/report-review?"+new URLSearchParams({campaign,student,message}));
  if(!await facultyReviewAccess(userId,campaign))redirect("/teacher/report-review");
  if(!reviewDecision(decision,notes,form.get("acknowledge")==="yes"))finish("Confirm all listed files for approval, or describe the changes needed. Notes must be 3,000 characters or fewer.");
  const pack=await savedReportReviewPack(campaign,student);
  if(!pack||pack.revision!==revision)finish("The report changed. Open the current version before reviewing again.");
  const saved=await db.$transaction(async tx=>{
    // Serialise with grant revocation. A revoked reviewer cannot save a decision.
    await tx.$queryRaw`SELECT campaignId FROM TermReportReviewer WHERE campaignId = ${campaign} AND teacherUserId = ${userId} FOR UPDATE`;
    const grant=await tx.termReportReviewer.findUnique({where:{campaignId_teacherUserId:{campaignId:campaign,teacherUserId:userId}}});
    const teacher=await tx.teacherProfile.findFirst({where:{userId,isActive:true,user:{role:"TEACHER",status:"ACTIVE"}},select:{id:true}});
    if(!grant?.enabled||!teacher)return false;
    const key={campaignId:campaign,studentId:student,teacherUserId:userId,revision};
    await tx.termReportFacultyReview.upsert({where:{campaignId_studentId_teacherUserId_revision:key},create:{...key,decision,notes},update:{decision,notes}});
    return true;
  });
  if(!saved)redirect("/teacher/report-review");
  finish("Faculty review saved privately. No reports were published.");
}
