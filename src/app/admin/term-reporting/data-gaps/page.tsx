import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { AdminLoginModal } from "@/components/admin/AdminLoginModal";
import { buildStudentDraft, loadQuizCandidates, loadReportWorkspace } from "@/lib/student-reports/live-data";
import { recordedRatio, validPercentage, type StudentReportData } from "@/lib/student-reports/model";

export const dynamic="force-dynamic";

function missing(draft:StudentReportData) {
  const c=draft.community;
  const gaps=draft.assessments.filter(a=>!recordedRatio(a.obtainedMarks,a.maximumMarks)?.denominator&&!validPercentage(a.percentage)&&!a.qualitativeResult).map(a=>a.label+" assessment");
  if(draft.homeworkSubmittedCount===undefined&&!draft.homework)gaps.push("Homework submissions");
  if(!c?.qabilaName)gaps.push("Qabila membership");
  if(c?.netPoints===undefined)gaps.push("Qabila points");
  if(!c?.badges?.length)gaps.push("Character badges");
  if(!c?.weeklyRecognition?.length)gaps.push("Mumin/Mumina of the Week");
  if(!c?.linkedFamilyRecognition?.length)gaps.push("Mum of the Week");
  if(c?.sunnah?.recordedDays===undefined&&c?.sunnah?.recordedPoints===undefined)gaps.push("Sunnah tracker");
  if(c?.fardh?.recordedDays===undefined)gaps.push("Fardh tracker");
  if(c?.participation?.classEvents===undefined)gaps.push("Confirmed class participation");
  if(c?.participation?.communityChatDays===undefined)gaps.push("Community chat activity");
  return gaps;
}
export default async function ReportDataGaps({searchParams}:{searchParams:Promise<{campaign?:string}>}) {
  const session=await getCurrentSession();
  if(!session||session.user.role!=="ADMIN"||session.user.status!=="ACTIVE")return <AdminLoginModal returnTo="/admin/term-reporting"/>;
  const params=await searchParams, workspace=await loadReportWorkspace(params.campaign);
  if(!workspace)return <main className="section-container py-6">No report campaign found.</main>;
  const candidates=await loadQuizCandidates(workspace);
  const rows:{name:string;id:string;gaps:string[];checks:string[];coverage:string}[]=[];
  // Reuse the selected quiz evidence once; bounded batches avoid a burst of
  // dozens of simultaneous database reads. No student records are modified.
  for(let start=0;start<workspace.learners.length;start+=4) {
    const batch=await Promise.all(workspace.learners.slice(start,start+4).map(async learner=>{
      const draft=await buildStudentDraft(workspace,learner.id,workspace.quizKeys,undefined,candidates);
      const gaps=draft?missing(draft):["No report scope"];
      const checks=draft?.draftWarnings?.filter(w=>!w.startsWith("No ")&&!w.startsWith("Confirm optional omissions"))??[];
      return {name:learner.name,id:learner.id,gaps,checks,coverage:learner.submitted+"/"+learner.coverage.length};
    }));
    rows.push(...batch);
  }
  const counts=new Map<string,number>();
  for(const row of rows)for(const gap of row.gaps)counts.set(gap,(counts.get(gap)??0)+1);
  const query=new URLSearchParams({tab:"student-reports",campaign:workspace.campaign.id});
  return <main className="section-container space-y-4 py-6 text-[#22304a]">
    <Link className="text-sm underline" href={"/admin/term-reporting?"+query}>Back to report preparation</Link>
    <h1 className="text-2xl font-bold">Learner evidence checklist</h1>
    <p className="text-sm text-slate-600">{workspace.campaign.term.title} · {rows.length} eligible learners. Missing records do not imply zero marks, lack of effort or missed prayers. Awards and trackers are optional. These checks stay private.</p>
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{[...counts].sort((a,b)=>b[1]-a[1]).map(([label,count])=><div className="rounded-xl border bg-white p-3" key={label}><div className="text-xl font-semibold">{count}</div><div className="text-sm">{label}</div></div>)}</div>
    <div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr><th className="p-3">Learner</th><th className="p-3">Reviews</th><th className="p-3">No verified record</th><th className="p-3">Other preparation checks</th></tr></thead><tbody>{rows.map(row=><tr key={row.id} className="border-t align-top"><td className="p-3 font-semibold"><Link prefetch={false} className="underline" href={"/admin/term-reporting/student-draft?"+new URLSearchParams({campaign:workspace.campaign.id,student:row.id})}>{row.name}</Link></td><td className="p-3">{row.coverage}</td><td className="p-3">{row.gaps.length?<ul className="list-disc pl-4">{row.gaps.map(gap=><li key={gap}>{gap}</li>)}</ul>:"All listed evidence types recorded"}</td><td className="p-3">{row.checks.length?<ul className="list-disc space-y-1 pl-4">{row.checks.map((check,i)=><li key={i}>{check}</li>)}</ul>:"None"}</td></tr>)}</tbody></table></div>
  </main>;
}
