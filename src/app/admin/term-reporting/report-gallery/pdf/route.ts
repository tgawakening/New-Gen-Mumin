import { getCurrentSession } from "@/lib/auth/session";
import { loadReportWorkspace } from "@/lib/student-reports/live-data";
import { preparePrintSelection, createReportGalleryPreview, isReportGalleryView } from "@/lib/student-reports/pakistan-print-pack";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff","X-Frame-Options":"SAMEORIGIN","Content-Security-Policy":"frame-ancestors 'self'"};
const error=(message:string,status:number)=>new Response(message,{status,headers});
export async function GET(request:Request){
  const session=await getCurrentSession();
  if(session?.user.role!=="ADMIN"||session.user.status!=="ACTIVE")return error("Administrator sign-in required.",403);
  const params=new URL(request.url).searchParams;
  const campaign=params.get("campaign"),student=params.get("student"),view=params.get("view"),revision=params.get("revision");
  if(!campaign||!student||!isReportGalleryView(view)||!revision||! /^[a-f0-9]{64}$/.test(revision))return error("Invalid report preview parameters.",400);
  try{
    const workspace=await loadReportWorkspace(campaign);
    if(!workspace)return error("Campaign not found.",404);
    const items=await preparePrintSelection(workspace,[student]);
    const item=items?.[0];
    if(!item)return error("No eligible report is available for this learner.",404);
    if(item.revision!==revision)return error("Report changed. Reopen the gallery to review the current version.",409);
    // The preview always retains its private label, even if all reviews are approved.
    // Approval and watermark-free exports remain exclusive to the existing ZIP workflow.
    const pdf=await createReportGalleryPreview(workspace,item,view);
    return new Response(new Uint8Array(pdf),{headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":'inline; filename="Gen-M_Private_Report_Preview.pdf"'}});
  }catch{return error("The report preview could not be rendered. Check current report preparation and uploaded PDFs.",500);}
}
