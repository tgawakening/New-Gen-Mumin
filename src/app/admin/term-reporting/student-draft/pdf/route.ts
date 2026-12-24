import { getCurrentSession } from "@/lib/auth/session";
import { buildStudentDraft, loadReportWorkspace } from "@/lib/student-reports/live-data";
import { db } from "@/lib/db";
import { reportPrintFiles } from "@/lib/student-reports/packs";
import { createDepartmentPrintPdf } from "@/lib/student-reports/append-packs";
import { createStudentReportPdf } from "@/lib/student-reports/pdf";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store, max-age=0" };
export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session || session.user.role !== "ADMIN" || session.user.status !== "ACTIVE") return new Response("Administrator sign-in required.", { status: 403, headers: noStore });
  const params = new URL(request.url).searchParams;
  const campaign = params.get("campaign"), student = params.get("student");
  if (!campaign || !student) return new Response("Missing report parameters.", { status: 400, headers: noStore });
  try {
    const workspace = await loadReportWorkspace(campaign);
    const draft = workspace ? await buildStudentDraft(workspace, student, params.getAll("quiz").slice(0,100),params.get("arabicLevel") ?? undefined) : null;
    if (!draft || !workspace) return new Response("Draft not available.", { status: 404, headers: noStore });
    const documentKey = params.get("document");
    let pdf: Uint8Array, filename: string;
    if (documentKey) {
      const file = reportPrintFiles(draft,workspace.documents).find(item=>item.key===documentKey);
      if (!file) return new Response("Document does not match this learner's report scope.", {status:404,headers:noStore});
      const stored = await db.termReportDocument.findUnique({where:{campaignId_packKey:{campaignId:campaign,packKey:file.packKey}},select:{sha256:true,contents:true}});
      if (!stored || stored.sha256!==file.sha256) return new Response("Document was updated. Reopen the report preview.",{status:409,headers:noStore});
      pdf=await createDepartmentPrintPdf(stored.contents,file);
      filename="GenM_"+file.key.replace(/[^a-z0-9-]/gi,"_")+"_Draft.pdf";
    } else {
      // The default is the individual report ONLY. No department pages are
      // appended, so a family receives a readable report and separate booklets.
      pdf=new Uint8Array(createStudentReportPdf(draft));
      const learnerName=draft.student.name.normalize("NFKD").replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"").slice(0,80) || "Learner";
      filename="GenM_"+learnerName+"_"+student.slice(-6)+"_Individual_Report_Draft.pdf";
    }
    const disposition=params.get("download")==="1"?"attachment":"inline";
    return new Response(Buffer.from(pdf), { headers: { ...noStore, "Content-Type": "application/pdf", "Content-Disposition": disposition+'; filename="'+filename+'"', "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN", "Content-Security-Policy": "frame-ancestors 'self'" } });
  } catch {
    // Never log private report data, remarks or identities.
    return new Response("Private draft rendering failed. Review the source records.", { status: 500, headers: noStore });
  }
}
