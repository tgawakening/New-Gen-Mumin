import Link from "next/link";
import { PDFDocument } from "pdf-lib";
import { getCurrentSession } from "@/lib/auth/session";
import { AdminLoginModal } from "@/components/admin/AdminLoginModal";
import { loadReportWorkspace, buildStudentDraft, loadQuizCandidates } from "@/lib/student-reports/live-data";
import { A4, auditReportLayout, layoutStudentReport } from "@/lib/student-reports/layout";
import { createStudentReportPdf } from "@/lib/student-reports/pdf";

export const dynamic="force-dynamic";
export const runtime="nodejs";
const base="/admin/term-reporting/report-gallery";
const batch=8;

// Only an active administrator may request a real-data, read-only preflight.
// Bound each request to eight learners and never return their assessment text.
export default async function LayoutAudit({searchParams}:{searchParams:Promise<{campaign?:string;offset?:string}>}){
  const session=await getCurrentSession();
  if(session?.user.role!=="ADMIN"||session.user.status!=="ACTIVE")return <AdminLoginModal returnTo="/admin/term-reporting"/>;
  const params=await searchParams;
  const workspace=await loadReportWorkspace(params.campaign);
  if(!workspace)return <main className="section-container py-6"><Link href={base}>Back to reports</Link><p>No evaluation campaign is available.</p></main>;
  const learners=workspace.learners.filter(learner=>learner.coverage.length);
  const requested=params.offset&&/^\d+$/.test(params.offset)?Number(params.offset):0;
  const offset=Math.min(Number.isSafeInteger(requested)?requested:0,Math.max(0,Math.floor((learners.length-1)/batch)*batch));
  const current=learners.slice(offset,offset+batch);
  const candidates=workspace.quizKeys.length?await loadQuizCandidates(workspace):[];
  const rows:{id:string;name:string;pages:number;issue:string;heightMm?:number}[]=[];
  for(const learner of current){
    try{
      const draft=await buildStudentDraft(workspace,learner.id,[],undefined,candidates);
      if(!draft){rows.push({id:learner.id,name:learner.name,pages:0,issue:"No report available"});continue;}
      const data={...draft,draft:false,draftWarnings:undefined};
      const pages=layoutStudentReport(data);
      const issues=auditReportLayout(pages);
      if(issues.length){rows.push({id:learner.id,name:learner.name,pages:pages.length,issue:issues.map(i=>"Page "+i.page+": "+i.kind).join("; ")});continue;}
      // Load the actual vector PDF produced by the final print renderer.
      const pdf=await PDFDocument.load(await createStudentReportPdf(data));
      const height=pages[0].height??A4.height;
      const valid=pdf.getPageCount()===2&&pages.length===2&&pdf.getPages().every(page=>Math.abs(page.getWidth()-A4.width)<.5&&Math.abs(page.getHeight()-height)<.5);
      rows.push({id:learner.id,name:learner.name,pages:pdf.getPageCount(),heightMm:Math.round(height*25.4/72),issue:valid?"":"PDF page dimensions or page count do not match"});
    }catch{
      rows.push({id:learner.id,name:learner.name,pages:0,issue:"PDF could not be generated. Review source data and layout."});
    }
  }
  const href=(index:number)=>base+"/layout-audit?"+new URLSearchParams({campaign:workspace.campaign.id,offset:String(index)});
  const passed=rows.filter(row=>!row.issue).length;
  const gallery=base+"?"+new URLSearchParams({campaign:workspace.campaign.id,view:"individual"});
  return <main className="section-container space-y-5 py-6 text-[#22304a]">
    <Link href={gallery} className="text-sm underline">Back to student reports</Link>
    <div><h1 className="text-2xl font-bold">Student report layout check</h1><p className="mt-1 text-sm text-slate-600">{workspace.campaign.term.title} · {learners.length} eligible students</p></div>
    <div className="rounded-xl border bg-white p-4"><p className="font-semibold">{passed}/{rows.length} reports passed · Students {rows.length?offset+1:0}–{offset+rows.length} of {learners.length}</p><p className="mt-1 text-sm text-slate-600">Checks exactly two matching pages, text and icon collisions, printable bounds and successful PDF generation. A taller PDF preserves full remarks; print on A4 using Fit to printable area, or on matching longer paper at actual size. This check does not approve or publish reports.</p></div>
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr><th className="p-3">Student</th><th className="p-3">Pages</th><th className="p-3">PDF paper size (mm)</th><th className="p-3">Layout check</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.id} className="border-t"><td className="p-3"><Link href={base+"?"+new URLSearchParams({campaign:workspace.campaign.id,student:row.id,view:"individual"})} className="font-medium underline">{row.name}</Link></td><td className="p-3">{row.pages||"—"}</td><td className="p-3">{row.heightMm?"210 × "+row.heightMm:"—"}</td><td className={"p-3 "+(row.issue?"text-red-700":"text-emerald-800")}>{row.issue||"Passed"}</td></tr>)}</tbody></table>
    </div>
    <nav className="flex flex-wrap gap-3" aria-label="Report layout check batches">{offset>0&&<Link prefetch={false} className="rounded-xl border bg-white px-4 py-2 text-sm font-semibold" href={href(Math.max(0,offset-batch))}>Previous students</Link>}{offset+batch<learners.length&&<Link prefetch={false} className="rounded-xl bg-[#214b4b] px-4 py-2 text-sm font-semibold text-white" href={href(offset+batch)}>Next students</Link>}</nav>
  </main>;
}
