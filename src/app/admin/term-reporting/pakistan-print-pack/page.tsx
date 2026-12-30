import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { AdminLoginModal } from "@/components/admin/AdminLoginModal";
import { loadReportWorkspace } from "@/lib/student-reports/live-data";
import { departmentLabels } from "@/lib/student-reports/readiness";
import { preparePrintSelection } from "@/lib/student-reports/pakistan-print-pack";
import { printSelection, MAX_PRINT_LEARNERS } from "@/lib/student-reports/print-approval";
import { isDuaGiftTerm } from "@/lib/student-reports/dua-gift";

export const dynamic="force-dynamic";
export const runtime="nodejs";
const path="/admin/term-reporting/pakistan-print-pack";
const panel="space-y-4 rounded-2xl border bg-white p-4 sm:p-6";
const primary="rounded-xl bg-[#214b4b] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50";
export default async function PakistanPrintPack({searchParams}:{searchParams:Promise<{campaign?:string;student?:string|string[]}>}) {
  const session=await getCurrentSession();
  if(session?.user.role!=="ADMIN" || session.user.status!=="ACTIVE")return <AdminLoginModal returnTo="/admin/term-reporting"/>;
  const params=await searchParams;
  const workspace=await loadReportWorkspace(params.campaign);
  if(!workspace)return <main className="section-container space-y-4 py-6"><Link href="/admin/term-reporting">Back to report preparation</Link><p>No evaluation campaign available.</p></main>;
  const campaign=workspace.campaign.id, eligible=workspace.learners.filter(learner=>learner.coverage.length);
  const raw=Array.isArray(params.student)?params.student:params.student?[params.student]:[];
  const ids=printSelection(raw);
  const items=ids?await preparePrintSelection(workspace,ids):null;
  const valid=Boolean(items&&items.length&&!items.some(item=>item.blockers.length));
  const exceptions=items?.some(item=>item.exceptions.length)??false;
  const back="/admin/term-reporting?"+new URLSearchParams({campaign,tab:"student-reports"});
  return <main className="section-container space-y-5 py-6 text-[#22304a]">
    <Link href={back} className="text-sm underline">Back to student reports</Link>
    <div><h1 className="text-2xl font-bold">Pakistan Print Pack</h1><p className="mt-1 text-sm text-slate-600">{workspace.campaign.term.title} · Private administrator export</p></div>
    <div className="rounded-xl border border-[#b7cfc5] bg-[#eaf1ed] p-4 text-sm text-[#214b4b]"><p className="font-semibold">Print original PDFs only</p><p className="mt-1">Open the downloaded PDFs in a PDF viewer, not Microsoft Word. Word conversion may move text, icons and headings. Use A4, check the print preview and approve one printed sample before printing the full set.</p></div>
    <section className={panel}>
      <h2 className="text-lg font-semibold">1. Select students</h2>
      <p className="text-sm text-slate-600">Choose the learners receiving hard copies. Only saved report settings and matching class documents are used. Up to {MAX_PRINT_LEARNERS} students per ZIP.</p>
      <form action={path} method="get" className="space-y-4">
        <input type="hidden" name="campaign" value={campaign}/>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {eligible.map(learner=><label key={learner.id} className="flex cursor-pointer items-start gap-3 rounded-xl border bg-slate-50 p-3">
            <input className="mt-1 h-4 w-4 shrink-0" type="checkbox" name="student" value={learner.id} defaultChecked={raw.includes(learner.id)}/>
            <span className="min-w-0 flex-1"><span className="block font-semibold">{learner.name}</span><span className="mt-1 block text-xs text-slate-600">{learner.coverage.map(c=>departmentLabels[c.department]).join(" · ")}</span><span className="mt-1 block text-xs">{learner.submitted}/{learner.coverage.length} questionnaire departments submitted</span></span>
          </label>)}
        </div>
        {!eligible.length&&<p className="text-sm text-slate-600">No eligible reports found.</p>}
        <button className={primary} disabled={!eligible.length}>Review selected print packs</button>
      </form>
      {raw.length&&!items?<p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Choose up to {MAX_PRINT_LEARNERS} different eligible learners. No files were exported.</p>:null}
    </section>
    {items&&<section className={panel} aria-label="Print pack verification">
      <div><h2 className="text-lg font-semibold">2. Review {items.length} selected student packs</h2><p className="mt-1 text-sm text-slate-600">Check the current version, faculty decisions, source documents and any missing records. Changes to a report or review invalidate this confirmation.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        {items.map(item=><article key={item.id} className="space-y-3 rounded-xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{item.name}</h3><span className={"rounded-full px-2 py-1 text-xs font-semibold "+(item.blockers.length?"bg-red-100 text-red-800":item.exceptions.length?"bg-amber-100 text-amber-900":"bg-emerald-100 text-emerald-900")}>{item.blockers.length?"Blocked":item.exceptions.length?"Admin decision required":"Ready for final approval"}</span></div>
          <p className="text-xs text-slate-600">Version {item.revision.slice(0,10)} · {item.approved}/{item.reviewerCount} current faculty approvals</p>
          <ul className="space-y-2 text-sm">
            <li className="font-semibold">01 · Individual student report <span className="block text-xs font-normal text-slate-600">Colour on matte A4</span></li>
            {item.files.length>0&&<li><span className="font-semibold">02 · Combined departmental booklet</span><span className="block text-xs text-slate-600">Standard A4, double-sided · Includes these sections in order:</span><ol className="mt-1 list-decimal space-y-1 pl-5 text-xs">{item.files.map(file=><li key={file.key}>{file.label}</li>)}</ol></li>}
          </ul>
          {item.blockers.length>0&&<ul className="list-disc space-y-1 rounded-lg bg-red-50 p-3 pl-7 text-xs text-red-900">{item.blockers.map(message=><li key={message}>{message}</li>)}</ul>}
          {item.exceptions.length>0&&<ul className="list-disc space-y-1 rounded-lg bg-amber-50 p-3 pl-7 text-xs text-amber-900">{item.exceptions.map(message=><li key={message}>{message}</li>)}</ul>}
          <details className="rounded-lg border p-3 text-xs"><summary className="cursor-pointer font-semibold">Preparation notes ({item.draft.draftWarnings?.length??0})</summary><ul className="mt-2 list-disc space-y-1 pl-4">{item.draft.draftWarnings?.map((message,index)=><li key={index}>{message}</li>)}</ul></details>
          <Link prefetch={false} className="inline-flex rounded-lg bg-[#214b4b] px-3 py-2 text-sm font-semibold text-white" href={"/admin/term-reporting/report-gallery?"+new URLSearchParams({campaign,student:item.id})}>Preview whole print design</Link>
          <Link prefetch={false} className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold" href={"/admin/term-reporting/student-draft?"+new URLSearchParams({campaign,student:item.id})}>Open report preview</Link>
        </article>)}
      </div>
      <div className="rounded-xl bg-[#eaf1ed] p-4 text-sm">
        <p className="font-semibold">ZIP contents</p>
        <p className="mt-1">{items.length} student folders, {items.length} individual reports and {items.filter(item=>item.files.length>0).length} combined departmental booklets. Printing instructions include the actual page counts and estimated duplex sheets.</p>
        {isDuaGiftTerm(workspace.campaign.term)&&<p className="mt-1">One shared original dua PDF, to print {items.length} times on thicker double-sided A4 card.</p>}
      </div>
    </section>}
    {items&&<section className={panel}>
      <h2 className="text-lg font-semibold">3. Approve and download ZIP</h2>
      {!valid?<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-900">Resolve the blocked reports or remove those students from the selection before exporting. No partial ZIP will be produced.</p>:
      <form method="post" action={path+"/download"} encType="multipart/form-data" className="space-y-4">
        <input type="hidden" name="campaign" value={campaign}/>
        {items.map(item=><div key={item.id}><input type="hidden" name="student" value={item.id}/><input type="hidden" name="token" value={item.token}/></div>)}
        <div className="rounded-xl border p-4">
          <label className="block text-sm font-semibold">Courier dispatch list (optional)<input type="file" name="dispatch" accept=".pdf,application/pdf" className="mt-2 block max-w-full text-sm"/></label>
          <p className="mt-2 text-xs text-slate-600">Upload the private address list prepared for these selected students. The PDF is included once and is not stored on the website.</p>
          <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" name="dispatchConfirmed" value="yes" className="mt-1"/>If attaching a dispatch list, I confirm its addresses match these recipients and it is for the authorised printer/courier only.</label>
        </div>
        {exceptions&&<label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm"><input type="checkbox" name="acceptExceptions" value="yes" required className="mt-1"/>I explicitly authorise printing despite the incomplete faculty approvals or missing submitted questionnaires listed above. I have checked the available responses and accept these gaps.</label>}
        <label className="flex items-start gap-3 rounded-xl border bg-slate-50 p-4 text-sm"><input type="checkbox" name="approve" value="yes" required className="mt-1"/>I have reviewed these exact report versions, corresponding programme files, and preparation notes. I approve this selected set for printing and acknowledge any optional missing records.</label>
        <button className={primary}>Approve &amp; download print ZIP</button>
        <p className="text-xs text-slate-600">This approval applies to this download only. It does not publish reports to parent or student portals or change faculty review decisions. Keep the ZIP private.</p>
      </form>}
    </section>}
  </main>;
}

