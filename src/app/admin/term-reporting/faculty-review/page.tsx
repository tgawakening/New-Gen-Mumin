import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { AdminLoginModal } from "@/components/admin/AdminLoginModal";
import { loadReportWorkspace,buildStudentDraft,loadQuizCandidates } from "@/lib/student-reports/live-data";
import { db } from "@/lib/db";
import { reportRevision } from "@/lib/student-reports/review-version";
import { reportPrintFiles } from "@/lib/student-reports/packs";
import { reviewLabel } from "@/lib/student-reports/faculty-review";
import { setReportReviewer } from "./actions";
export const dynamic="force-dynamic";
const path="/admin/term-reporting";
const panel="rounded-2xl border bg-white p-4 sm:p-6 space-y-4";
const date=new Intl.DateTimeFormat("en-GB",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Karachi"});
export default async function FacultyReviewAdmin({searchParams}:{searchParams:Promise<{campaign?:string;message?:string;verify?:string}>}){
  const session=await getCurrentSession();
  if(session?.user.role!=="ADMIN"||session.user.status!=="ACTIVE")return <AdminLoginModal returnTo="/admin/term-reporting"/>;
  const params=await searchParams,workspace=await loadReportWorkspace(params.campaign);
  if(!workspace)return <main className="section-container py-6"><Link href={path}>Back to reporting</Link><p>No campaign available.</p></main>;
  const campaign=workspace.campaign.id;
  const [teachers,grants,reviews]=await Promise.all([
    db.teacherProfile.findMany({where:{isActive:true,user:{role:"TEACHER",status:"ACTIVE"}},select:{userId:true,user:{select:{firstName:true,lastName:true}},programAssignments:{select:{program:{select:{title:true}}}}}}),
    db.termReportReviewer.findMany({where:{campaignId:campaign}}),
    db.termReportFacultyReview.findMany({where:{campaignId:campaign},orderBy:{updatedAt:"desc"}}),
  ]);
  const names=new Map(teachers.map(t=>[t.userId,[t.user.firstName,t.user.lastName].filter(Boolean).join(" ")]));
  const active=new Set(grants.filter(grant=>grant.enabled&&names.has(grant.teacherUserId)).map(grant=>grant.teacherUserId));
  const learners=workspace.learners.filter(item=>item.coverage.length);
  const latest=new Map<string,typeof reviews[number]>();
  for(const review of reviews){const key=review.studentId+":"+review.teacherUserId;if(!latest.has(key))latest.set(key,review);}
  // Explicit verification refreshes current versions only for learner packs
  // with recorded reviews. Bounded concurrency avoids exhausting the DB pool.
  const revisions=new Map<string,string>();
  const verify=params.verify==="1";
  if(verify&&reviews.length){
    const reviewed=learners.filter(learner=>reviews.some(review=>review.studentId===learner.id&&active.has(review.teacherUserId)));
    const candidates=workspace.quizKeys.length?await loadQuizCandidates(workspace):[];
    for(let i=0;i<reviewed.length;i+=3)await Promise.all(reviewed.slice(i,i+3).map(async learner=>{
      const draft=await buildStudentDraft(workspace,learner.id,[],undefined,candidates);
      if(draft)revisions.set(learner.id,reportRevision(draft,reportPrintFiles(draft,workspace.documents)));
    }));
  }
  const currentFor=(learnerId:string,userId:string)=>reviews.find(review=>review.studentId===learnerId&&review.teacherUserId===userId&&review.revision===revisions.get(learnerId));
  const fullyApproved=verify&&active.size>0?learners.filter(learner=>learner.complete&&Array.from(active).every(id=>currentFor(learner.id,id)?.decision==="APPROVED")).length:0;
  return <main className="section-container space-y-5 py-6 text-[#22304a]">
    <Link href={path+"?"+new URLSearchParams({tab:"student-reports",campaign})} className="text-sm underline">Back to student reports</Link>
    <h1 className="text-2xl font-bold">Faculty report review</h1>
    <section className={panel}><div><h2 className="text-xl font-semibold">{workspace.campaign.term.title}</h2><p className="mt-2 text-sm text-slate-600">Choose only authorised faculty coordinators to review all eligible private student reports and their matching class documents for this term. No student access or report publication is granted.</p></div>
      {params.message&&<p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">{params.message}</p>}
      <div className="rounded-xl border bg-slate-50 p-4"><label className="text-sm font-semibold">Teacher portal link</label><input readOnly value="https://genmumin.com/teacher/report-review" aria-label="Teacher report review link" className="mt-2 w-full rounded-lg border bg-white p-2 text-sm"/><p className="mt-2 text-xs text-slate-600">Share this link with the selected reviewers after assigning access. It also appears as Report Review in the teacher navigation.</p></div>
      <div className="divide-y">{teachers.sort((a,b)=>(names.get(a.userId)??"").localeCompare(names.get(b.userId)??"")).map(teacher=><form action={setReportReviewer} key={teacher.userId} className="flex flex-wrap items-start justify-between gap-3 py-4"><input type="hidden" name="campaign" value={campaign}/><input type="hidden" name="teacher" value={teacher.userId}/><div className="min-w-0 flex-1"><p className="font-semibold">{names.get(teacher.userId)}</p><p className="text-xs text-slate-600">{teacher.programAssignments.map(item=>item.program.title).join(" · ")}</p>{active.has(teacher.userId)?<p className="mt-2 text-xs font-semibold text-emerald-800">Access assigned · {learners.filter(l=>latest.has(l.id+":"+teacher.userId)).length}/{learners.length} decisions recorded</p>:<label className="mt-2 flex items-start gap-2 text-xs"><input type="checkbox" name="confirm" value="yes" required/>Authorise review of all eligible learners' private report packs for this term.</label>}</div><button name="action" value={active.has(teacher.userId)?"revoke":"grant"} className="rounded-xl border bg-white px-4 py-2 text-sm font-semibold">{active.has(teacher.userId)?"Revoke access":"Assign reviewer"}</button></form>)}</div>
      {grants.some(g=>g.enabled&&!names.has(g.teacherUserId))&&<p className="text-sm text-slate-600">Inactive teacher accounts cannot access these reports, even if previously assigned.</p>}
    </section>
    <section className={panel}><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-semibold">Review decisions by student</h2><Link prefetch={false} className="rounded-xl border bg-[#214b4b] px-4 py-2 text-sm font-semibold text-white" href={path+"/faculty-review?"+new URLSearchParams({campaign,verify:"1"})}>Verify current versions</Link></div><p className="text-sm text-slate-600">Recorded decisions refer to the version reviewed. Verify all current versions before making a release decision. All reports remain private drafts.</p>{verify&&<p className="rounded-xl border bg-[#eaf1ed] p-3 text-sm font-semibold">{fullyApproved}/{learners.length} learner packs have complete departmental questionnaires and current approvals from all active reviewers. Preparation gaps still require administrator review.</p>}
      <div className="divide-y">{learners.map(learner=><article key={learner.id} className="space-y-3 py-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{learner.name}</h3><Link prefetch={false} className="rounded-lg border px-3 py-2 text-sm font-semibold" href={path+"/student-draft?"+new URLSearchParams({campaign,student:learner.id})}>Preview & verify reviews</Link></div>{Array.from(active).map(userId=>{const previous=latest.get(learner.id+":"+userId),current=verify?currentFor(learner.id,userId):undefined,review=current??previous;return <div key={userId} className="rounded-lg border bg-slate-50 p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><span className="font-semibold">{names.get(userId)}</span><span>{verify?(current?reviewLabel(current.decision)+" · current":previous?"Updated since review":"Pending review"):(review?reviewLabel(review.decision)+" · recorded":"Pending review")}</span></div>{review&&<><p className="mt-1 text-xs text-slate-600">{date.format(review.updatedAt)} PKT · Version {review.revision.slice(0,10)}</p>{review.notes&&<p className="mt-2 whitespace-pre-wrap break-words">{review.notes}</p>}</>}</div>})}{!active.size&&<p className="text-sm text-slate-600">No active reviewers assigned.</p>}</article>)}</div>
    </section>
  </main>;
}
