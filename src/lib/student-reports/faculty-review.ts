import "server-only";
import { db } from "@/lib/db";
import { buildStudentDraft, loadReportWorkspace } from "./live-data";
import { reportPrintFiles } from "./packs";
import { reportRevision } from "./review-version";

// Grants do not expand a teacher's roster, programmes, admin privileges, or
// parent/student access. Only active teachers explicitly assigned to this term.
export async function facultyReviewAccess(userId: string, campaign: string) {
  const [teacher,grant] = await Promise.all([
    db.teacherProfile.findFirst({where:{userId,isActive:true,user:{role:"TEACHER",status:"ACTIVE"}},select:{id:true}}),
    db.termReportReviewer.findUnique({where:{campaignId_teacherUserId:{campaignId:campaign,teacherUserId:userId}},select:{enabled:true}}),
  ]);
  return !!teacher && grant?.enabled === true;
}
export async function facultyReviewCampaigns(userId: string) {
  const teacher=await db.teacherProfile.findFirst({where:{userId,isActive:true,user:{role:"TEACHER",status:"ACTIVE"}},select:{id:true}});
  if(!teacher)return [];
  return db.termReportReviewer.findMany({where:{teacherUserId:userId,enabled:true},select:{campaign:{select:{id:true,term:{select:{title:true,endDate:true}}}}},orderBy:{campaign:{term:{endDate:"desc"}}}});
}
export async function savedReportReviewPack(campaign:string,student:string) {
  const workspace=await loadReportWorkspace(campaign);
  if(!workspace)return null;
  // Only the saved administrative scope, quiz selection and Arabic level.
  const draft=await buildStudentDraft(workspace,student,[]);
  if(!draft)return null;
  const files=reportPrintFiles(draft,workspace.documents);
  return {workspace,draft,files,revision:reportRevision(draft,files)};
}
export function reviewLabel(decision:string) {
  return decision==="APPROVED"?"Approved":decision==="CHANGES_REQUESTED"?"Changes requested":"Pending review";
}
