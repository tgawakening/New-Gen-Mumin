import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentSession,getDashboardHome } from "@/lib/auth/session";
import { getTeacherNavItems } from "@/lib/teacher/nav";
import { TeacherDashboardFrame } from "@/components/dashboard/teacher/TeacherDashboardFrame";
import { duaGiftAttachment } from "@/lib/student-reports/dua-gift";
import { PrintPackPreview } from "@/components/admin/student-reports/PrintPackPreview";
import { facultyReviewCampaigns,facultyReviewAccess,savedReportReviewPack,reviewLabel } from "@/lib/student-reports/faculty-review";
import { loadReportWorkspace } from "@/lib/student-reports/live-data";
import { departmentLabels } from "@/lib/student-reports/readiness";
import { db } from "@/lib/db";
import { saveFacultyReview } from "./actions";

export const dynamic="force-dynamic";
const path="/teacher/report-review";
const panel="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6";
const button="inline-flex items-center rounded-xl border px-4 py-2 text-sm font-semibold hover:bg-slate-50";
export default async function FacultyReportReview({searchParams}:{searchParams:Promise<{campaign?:string;student?:string;message?:string;q?:string;status?:string}>}){
  const session=await getCurrentSession();
  if(!session)redirect("/auth/login?next="+encodeURIComponent(path));
  if(session.user.role!=="TEACHER")redirect(getDashboardHome(session.user.role));
  if(session.user.status!=="ACTIVE")redirect("/auth/login");
  const params=await searchParams;
  const grants=await facultyReviewCampaigns(session.user.id);
  const grant=params.campaign?grants.find(item=>item.campaign.id===params.campaign):grants[0];
  const campaign=grant?.campaign.id;
  const workspace=campaign&&await facultyReviewAccess(session.user.id,campaign)?await loadReportWorkspace(campaign):null;
  const reviews=workspace?await db.termReportFacultyReview.findMany({where:{campaignId:workspace.campaign.id,teacherUserId:session.user.id},orderBy:{updatedAt:"desc"}}):[];
  const learners=workspace?.learners.filter(item=>item.coverage.length)??[];
  const latest=new Map<string,typeof reviews[number]>();
  for(const review of reviews)if(!latest.has(review.studentId))latest.set(review.studentId,review);
  const selected=params.student?learners.find(student=>student.id===params.student):undefined;
  const pack=selected&&campaign?await savedReportReviewPack(campaign,selected.id):null;
  const current=pack?reviews.find(review=>review.studentId===selected?.id&&review.revision===pack.revision):undefined;
  const previous=selected?latest.get(selected.id):undefined;
  const href=(student?:string)=>path+"?"+new URLSearchParams({campaign:campaign??"",...(student?{student}:{}),...(params.q?{q:params.q}:{}),...(params.status?{status:params.status}:{})});
  const filtered=learners.filter(learner=>(!params.q||learner.name.toLowerCase().includes(params.q.toLowerCase()))&&(!params.status||params.status==="all"||(params.status==="pending"?!latest.has(learner.id):latest.get(learner.id)?.decision===params.status)));
  return <TeacherDashboardFrame title="Student Report Review" subtitle="Privately inspect the complete individual report and matching departmental documents. Send a recommendation to the reporting administrator." navItems={getTeacherNavItems()}>
    <nav className="flex flex-wrap gap-2" aria-label="Review terms">{grants.map(item=><Link key={item.campaign.id} className={button} aria-current={campaign===item.campaign.id?"page":undefined} href={path+"?"+new URLSearchParams({campaign:item.campaign.id})}>{item.campaign.term.title}</Link>)}</nav>
    {!workspace?<div className={panel}>No report review assignment is available. Ask the reporting administrator to assign access for the term.</div>:<>
      <section className={panel+" space-y-4"}>
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-[#214b4b]">{workspace.campaign.term.title}</h2><p className="text-sm text-slate-600">Private faculty review. An approval is a recommendation, not publication.</p></div>{selected&&<Link className={button} href={href()}>Back to all learners</Link>}</div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[["Reports",learners.length],["Approval recorded",learners.filter(l=>latest.get(l.id)?.decision==="APPROVED").length],["Changes requested",learners.filter(l=>latest.get(l.id)?.decision==="CHANGES_REQUESTED").length],["Awaiting review",learners.filter(l=>!latest.has(l.id)).length]].map(([label,count])=><div key={label} className="rounded-xl border bg-slate-50 p-3"><p className="text-2xl font-bold">{count}</p><p className="text-xs text-slate-600">{label}</p></div>)}</div>
        <p className="text-xs text-slate-600">Counts show recorded decisions. Open a report to check whether its current version still matches the decision.</p>
        {params.message&&<p role="status" className="rounded-xl border bg-amber-50 p-3 text-sm">{params.message}</p>}
      </section>
      {pack&&selected?<section className="space-y-5">
        <div className={panel+" flex flex-wrap items-center justify-between gap-3"}>
          <div><h2 className="text-xl font-bold">{selected.name}</h2><p className="mt-1 text-sm text-slate-600">{selected.coverage.map(c=>departmentLabels[c.department]).join(" · ")}</p><p className="mt-2 text-sm font-semibold text-[#214b4b]">{current?reviewLabel(current.decision):previous?"Updated since your review. Review again.":"Awaiting your review"} · Version {pack.revision.slice(0,10)}</p></div>
          <div className="flex gap-2">{learners.indexOf(selected)>0&&<Link className={button} href={href(learners[learners.indexOf(selected)-1].id)}>Previous</Link>}{learners.indexOf(selected)<learners.length-1&&<Link className={button} href={href(learners[learners.indexOf(selected)+1].id)}>Next</Link>}</div>
        </div>
        <PrintPackPreview key={pack.revision} sharedAttachment={duaGiftAttachment(workspace.campaign.id,workspace.campaign.term)} pdfPath={path+"/pdf?"+new URLSearchParams({campaign:campaign!,student:selected.id,revision:pack.revision})} files={pack.files.map(file=>({key:file.key,label:file.label,theme:file.theme,kind:file.kind,pages:file.lastPage-file.firstPage+1}))}/>
        <details className={panel}><summary className="cursor-pointer font-semibold">Preparation checks ({pack.draft.draftWarnings?.length??0})</summary><ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-slate-700">{pack.draft.draftWarnings?.map((warning,index)=><li key={index}>{warning}</li>)}</ul></details>
        <section className={panel+" space-y-4"}><h3 className="text-lg font-bold">Teacher remarks</h3>{pack.draft.evaluations.map((evaluation,index)=><article key={evaluation.id??index} className="rounded-xl border bg-slate-50 p-4 sm:p-5"><h4 className="mb-3 font-semibold text-[#214b4b]">{evaluation.departmentLabel} · {evaluation.teacherName}</h4><p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{evaluation.remarks||"No remarks recorded."}</p></article>)}</section>
        <form action={saveFacultyReview} className={panel+" space-y-4"}>
          <input type="hidden" name="campaign" value={campaign}/><input type="hidden" name="student" value={selected.id}/><input type="hidden" name="revision" value={pack.revision}/>
          <h3 className="text-lg font-bold">Your review decision</h3>
          <label className="block text-sm font-semibold">Adjustment requests / review notes<textarea name="notes" maxLength={3000} rows={4} defaultValue={current?.notes??""} className="mt-2 block w-full rounded-xl border p-3 font-normal" placeholder="Identify the page, incorrect record or adjustment needed."/></label>
          <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm"><input type="checkbox" name="acknowledge" value="yes" className="mt-1"/>I reviewed the individual PDF and all listed departmental documents for this version, including any preparation gaps.</label>
          <div className="flex flex-wrap gap-3"><button name="decision" value="APPROVED" className="rounded-xl bg-[#214b4b] px-5 py-3 font-semibold text-white">Approve report pack</button><button name="decision" value="CHANGES_REQUESTED" className="rounded-xl border border-amber-300 bg-amber-50 px-5 py-3 font-semibold text-amber-900">Request adjustments</button></div>
          <p className="text-xs text-slate-600">A changed report or attachment requires a new review. Only the administrator decides whether to release reports.</p>
        </form>
      </section>:<section className={panel+" space-y-3"}>
        <h2 className="text-lg font-bold">Learner report packs</h2>
        <form method="get" className="flex flex-wrap items-end gap-2"><input type="hidden" name="campaign" value={campaign}/><label className="flex-1 text-sm font-semibold">Search learner<input name="q" defaultValue={params.q??""} className="mt-1 block w-full rounded-xl border p-2" placeholder="Student name"/></label><label className="text-sm font-semibold">Recorded status<select name="status" defaultValue={params.status??"all"} className="mt-1 block rounded-xl border p-2"><option value="all">All</option><option value="pending">Awaiting review</option><option value="APPROVED">Approval recorded</option><option value="CHANGES_REQUESTED">Changes requested</option></select></label><button className={button}>Filter</button></form>
        <div className="divide-y">{filtered.map(learner=><Link prefetch={false} key={learner.id} href={href(learner.id)} className="flex flex-wrap items-center justify-between gap-3 py-4 hover:bg-slate-50"><div><div className="font-semibold text-[#214b4b]">{learner.name}</div><div className="mt-1 text-xs text-slate-600">{learner.coverage.map(c=>departmentLabels[c.department]).join(" · ")}</div></div><span className="rounded-full border px-3 py-1.5 text-xs font-semibold">{latest.has(learner.id)?reviewLabel(latest.get(learner.id)!.decision)+" · recorded":"Awaiting review"} · Open pack</span></Link>)}</div>{!filtered.length&&<p className="text-sm text-slate-600">No matching report packs.</p>}
      </section>}
    </>}
  </TeacherDashboardFrame>;
}
