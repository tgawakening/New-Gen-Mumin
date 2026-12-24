import { getCurrentSession } from "@/lib/auth/session";
import { facultyReviewAccess, savedReportReviewPack } from "@/lib/student-reports/faculty-review";
import { db } from "@/lib/db";
import { createDepartmentPrintPdf } from "@/lib/student-reports/append-packs";
import { createStudentReportPdf } from "@/lib/student-reports/pdf";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff","X-Frame-Options":"SAMEORIGIN","Content-Security-Policy":"frame-ancestors 'self'"};
export async function GET(request:Request) {
  const session=await getCurrentSession();
  const params=new URL(request.url).searchParams;
  const campaign=params.get("campaign"),student=params.get("student");
  if(session?.user.role!=="TEACHER"||session.user.status!=="ACTIVE"||!campaign||!student||!await facultyReviewAccess(session.user.id,campaign))return new Response("Faculty review access required.",{status:403,headers});
  try {
    const pack=await savedReportReviewPack(campaign,student);
    if(!pack)return new Response("Report unavailable.",{status:404,headers});
    if(pack.revision!==params.get("revision"))return new Response("Report updated. Reopen the review page.",{status:409,headers});
    const document=params.get("document");
    let pdf:Uint8Array,filename:string;
    if(document){
      const file=pack.files.find(item=>item.key===document);
      if(!file)return new Response("Document does not match this learner.",{status:404,headers});
      const stored=await db.termReportDocument.findUnique({where:{campaignId_packKey:{campaignId:campaign,packKey:file.packKey}},select:{sha256:true,contents:true}});
      if(!stored||stored.sha256!==file.sha256)return new Response("Document updated. Reopen the review page.",{status:409,headers});
      pdf=await createDepartmentPrintPdf(stored.contents,file);
      filename="GenM_"+file.key.replace(/[^a-z0-9-]/gi,"_")+"_Draft.pdf";
    }else{
      pdf=new Uint8Array(createStudentReportPdf(pack.draft));
      const name=pack.draft.student.name.normalize("NFKD").replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"").slice(0,80)||"Learner";
      filename="GenM_"+name+"_Individual_Report_Draft.pdf";
    }
    return new Response(Buffer.from(pdf),{headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":(params.get("download")==="1"?"attachment":"inline")+'; filename="'+filename+'"'}});
  }catch{return new Response("Private draft rendering failed.",{status:500,headers});}
}
