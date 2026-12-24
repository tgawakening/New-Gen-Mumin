"use server";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { db } from "@/lib/db";

export async function setReportReviewer(form:FormData) {
  const session=await getCurrentSession();
  if(session?.user.role!=="ADMIN"||session.user.status!=="ACTIVE")redirect("/admin");
  const campaign=String(form.get("campaign")??""),teacherUserId=String(form.get("teacher")??"");
  const enabled=form.get("action")==="grant";
  const finish=(message:string):never=>redirect("/admin/term-reporting/faculty-review?"+new URLSearchParams({campaign,message}));
  if(!["grant","revoke"].includes(String(form.get("action"))))finish("Invalid access action.");
  if(!await db.termEvaluationCampaign.findUnique({where:{id:campaign},select:{id:true}}))finish("Campaign not found.");
  const key={campaignId:campaign,teacherUserId};
  if(enabled){
    if(form.get("confirm")!=="yes")finish("Confirm access to all eligible private student report packs for this term.");
    const teacher=await db.teacherProfile.findFirst({where:{userId:teacherUserId,isActive:true,user:{role:"TEACHER",status:"ACTIVE"}},select:{id:true}});
    if(!teacher)finish("Select an active teacher.");
    await db.termReportReviewer.upsert({where:{campaignId_teacherUserId:key},create:{...key,enabled:true,updatedByUserId:session.user.id},update:{enabled:true,updatedByUserId:session.user.id}});
  }else{
    await db.termReportReviewer.updateMany({where:key,data:{enabled:false,updatedByUserId:session.user.id}});
  }
  finish(enabled?"Faculty review access assigned for this term only.":"Faculty review access revoked. Previous decisions preserved.");
}
