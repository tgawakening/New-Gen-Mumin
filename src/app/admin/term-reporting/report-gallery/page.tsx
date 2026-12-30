import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { AdminLoginModal } from "@/components/admin/AdminLoginModal";
import { loadReportWorkspace } from "@/lib/student-reports/live-data";
import { departmentLabels } from "@/lib/student-reports/readiness";
import { preparePrintSelection, isReportGalleryView, type ReportGalleryView } from "@/lib/student-reports/pakistan-print-pack";
import { isDuaGiftTerm } from "@/lib/student-reports/dua-gift";
import { ReportGalleryRoster } from "@/components/admin/student-reports/ReportGalleryRoster";

export const dynamic="force-dynamic";
export const runtime="nodejs";
const path="/admin/term-reporting/report-gallery";
const linkStyle="inline-flex min-h-10 items-center justify-center rounded-xl border px-3 py-2 text-sm font-semibold";
export default async function ReportGallery({searchParams}:{searchParams:Promise<{campaign?:string;student?:string;view?:string}>}){
  const session=await getCurrentSession();
  if(session?.user.role!=="ADMIN"||session.user.status!=="ACTIVE")return <AdminLoginModal returnTo="/admin/term-reporting"/>;
  const params=await searchParams,workspace=await loadReportWorkspace(params.campaign);
  if(!workspace)return <main className="section-container space-y-4 py-6"><Link href="/admin/term-reporting">Back to reporting</Link><p>No evaluation campaign is available.</p></main>;
  const campaign=workspace.campaign.id;
  const eligible=workspace.learners.filter(learner=>learner.coverage.length);
  const student=params.student?eligible.find(learner=>learner.id===params.student):eligible[0];
  const back="/admin/term-reporting?"+new URLSearchParams({campaign,tab:"student-reports"});
  if(!student)return <main className="section-container space-y-4 py-6"><Link href={back}>Back to student reports</Link><p>No eligible report matches this selection.</p><Link href={path+"?"+new URLSearchParams({campaign})}>Open all student reports</Link></main>;
  const items=await preparePrintSelection(workspace,[student.id]),item=items?.[0];
  if(!item)return <main className="section-container space-y-4 py-6"><Link href={back}>Back to student reports</Link><p>The selected learner has no available report.</p></main>;
  const tabs:{key:ReportGalleryView;label:string}[]=[{key:"full",label:"Whole report pack"},{key:"individual",label:"Individual report"}];
  if(item.files.length)tabs.push({key:"booklet",label:"Departmental booklet"});
  if(isDuaGiftTerm(workspace.campaign.term))tabs.push({key:"dua",label:"Dua gift"});
  const view=isReportGalleryView(params.view)&&tabs.some(tab=>tab.key===params.view)?params.view:"full";
  const href=(key:ReportGalleryView)=>path+"?"+new URLSearchParams({campaign,student:student.id,view:key});
  const pdfPath=path+"/pdf?"+new URLSearchParams({campaign,student:student.id,view,revision:item.revision});
  const printHref="/admin/term-reporting/pakistan-print-pack?"+new URLSearchParams({campaign,student:student.id});
  const reviewHref="/admin/term-reporting/student-draft?"+new URLSearchParams({campaign,student:student.id});
  return <main className="section-container space-y-4 py-6 text-[#22304a]">
    <Link href={back} className="text-sm underline">Back to student reports</Link>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="text-2xl font-bold sm:text-3xl">All Student Reports Preview</h1><p className="mt-1 text-sm text-slate-600">{workspace.campaign.term.title} · {eligible.length} eligible students</p></div>
      <div className="flex flex-wrap gap-2"><Link prefetch={false} href={path+"/layout-audit?"+new URLSearchParams({campaign})} className={linkStyle}>Check report layouts</Link><Link href={"/admin/term-reporting/pakistan-print-pack?"+new URLSearchParams({campaign})} className={linkStyle+" bg-[#214b4b] text-white"}>Prepare print packs</Link></div>
    </div>
    <div className="grid min-w-0 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <ReportGalleryRoster key={campaign} campaign={campaign} selected={student.id} view={view} learners={eligible.map(learner=>({id:learner.id,name:learner.name,summary:learner.coverage.map(c=>departmentLabels[c.department]).join(" · "),submitted:learner.submitted,departmentCount:learner.coverage.length}))}/>
      <section className="min-w-0 space-y-4 rounded-2xl border bg-white p-3 sm:p-5" aria-label="Selected student's print design">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="text-xl font-bold text-[#214b4b]">{student.name}</h2><p className="mt-1 text-xs text-slate-600">{student.coverage.map(c=>departmentLabels[c.department]).join(" · ")}</p><p className="mt-1 text-xs text-slate-600">Version {item.revision.slice(0,10)} · {item.approved}/{item.reviewerCount} current faculty approvals</p></div>
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">Private design preview</span>
        </div>
        <nav aria-label="Report preview type" className="flex flex-wrap gap-2 border-b pb-3">{tabs.map(tab=><Link prefetch={false} key={tab.key} href={href(tab.key)} aria-current={view===tab.key?"page":undefined} className={linkStyle+(view===tab.key?" bg-[#214b4b] text-white":" bg-white text-slate-700")}>{tab.label}</Link>)}</nav>
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-slate-600">{view==="full"?"Scroll through the individual report, enrolled departmental booklet and shared dua if available.":view==="booklet"?"Reports and planners in the matching programme order.":view==="individual"?"Individual report with the approved-print layout.":"Original two-page shared dua."}</p><a href={pdfPath} target="_blank" rel="noopener noreferrer" className={linkStyle}>Open PDF full screen</a></div>
        {item.blockers.length>0&&<div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900"><p className="font-semibold">Print blocked. Preview shows available material only.</p><ul className="mt-1 list-disc space-y-1 pl-5">{item.blockers.map(message=><li key={message}>{message}</li>)}</ul></div>}
        {item.exceptions.length>0&&<div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p className="font-semibold">Final administrator review required</p><ul className="mt-1 list-disc space-y-1 pl-5">{item.exceptions.map(message=><li key={message}>{message}</li>)}</ul></div>}
        <div className="overflow-hidden rounded-xl border bg-slate-100"><iframe key={pdfPath} title={student.name+" "+tabs.find(tab=>tab.key===view)?.label+" preview"} src={pdfPath+"#view=FitH&toolbar=1"} className="block h-[78vh] min-h-[500px] w-full border-0"/></div>
        <p className="text-xs text-slate-600">The academic pages use the exact final print layout with a small private preview label. The whole-pack PDF is for screen review. Print the two separate academic PDFs and dua from the approved ZIP. Open PDFs directly in a PDF viewer, not Microsoft Word, which may reflow the layout.</p>
        <div className="flex flex-wrap gap-2"><Link prefetch={false} href={reviewHref} className={linkStyle}>Review preparation and teacher feedback</Link><Link prefetch={false} href={printHref} className={linkStyle+" bg-[#214b4b] text-white"}>Review &amp; approve print ZIP</Link></div>
      </section>
    </div>
  </main>;
}

