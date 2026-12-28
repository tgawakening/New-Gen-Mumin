import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { AdminLoginModal } from "@/components/admin/AdminLoginModal";
import { buildStudentDraft, loadReportWorkspace } from "@/lib/student-reports/live-data";
import { db } from "@/lib/db";
import { reportRevision } from "@/lib/student-reports/review-version";
import { reviewLabel } from "@/lib/student-reports/faculty-review";
import { reportPrintFiles } from "@/lib/student-reports/packs";
import { duaGiftAttachment } from "@/lib/student-reports/dua-gift";
import { PrintPackPreview } from "@/components/admin/student-reports/PrintPackPreview";

export const dynamic = "force-dynamic";
export default async function StudentDraft({ searchParams }: { searchParams: Promise<{ campaign?: string; student?: string; quiz?: string | string[]; arabicLevel?: string }> }) {
  const session = await getCurrentSession();
  if (!session || session.user.role !== "ADMIN" || session.user.status !== "ACTIVE") return <AdminLoginModal returnTo="/admin/term-reporting" />;
  const params = await searchParams;
  const keys = Array.isArray(params.quiz) ? params.quiz : params.quiz ? [params.quiz] : [];
  const workspace = params.campaign && params.student ? await loadReportWorkspace(params.campaign) : null;
  const draft = workspace && params.student ? await buildStudentDraft(workspace,params.student,keys.slice(0,100),params.arabicLevel) : null;
  const back = new URLSearchParams({ tab: "student-reports", ...(params.campaign ? { campaign: params.campaign } : {}) });
  keys.slice(0,100).forEach(key => back.append("quiz", key));
  const backHref = "/admin/term-reporting?" + back.toString();
  if (!draft || !workspace) return <div className="section-container space-y-4 py-6"><Link href={backHref}>Back to reports</Link><p>No eligible report scope is available for this learner.</p></div>;
  const query = new URLSearchParams({ campaign: params.campaign!, student: params.student! });
  keys.slice(0,100).forEach(key => query.append("quiz", key));
  if (draft.arabicLevel) query.set("arabicLevel", draft.arabicLevel);
  const printFiles = reportPrintFiles(draft,workspace.documents);
  const revision=reportRevision(draft,printFiles);
  query.set("revision", revision);
  const pdf = "/admin/term-reporting/student-draft/pdf?" + query.toString();
  const [grants,reviews]=await Promise.all([
    db.termReportReviewer.findMany({where:{campaignId:workspace.campaign.id,enabled:true}}),
    db.termReportFacultyReview.findMany({where:{campaignId:workspace.campaign.id,studentId:params.student},orderBy:{updatedAt:"desc"}}),
  ]);
  const teachers=await db.teacherProfile.findMany({where:{userId:{in:grants.map(g=>g.teacherUserId)},isActive:true,user:{role:"TEACHER",status:"ACTIVE"}},select:{userId:true,user:{select:{firstName:true,lastName:true}}}});

  return <main className="section-container space-y-4 py-6 text-[#22304a]">
    <Link href={backHref} className="text-sm underline">Back to report preparation</Link>
    <h1 className="text-2xl font-bold">{draft.student.name} · Private report draft</h1>
    <Link prefetch={false} href={"/admin/term-reporting/report-gallery?"+new URLSearchParams({campaign:workspace.campaign.id,student:params.student!})} className="inline-flex rounded-xl bg-[#214b4b] px-4 py-2 text-sm font-semibold text-white">Preview complete saved print design</Link>
    <details className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Admin review checklist ({draft.draftWarnings?.length ?? 0}) · Private draft</summary>
      <p className="mt-2 text-sm">The preview contains recorded results only. Missing records and unapproved documents are listed here, never on the student pages. Review these omissions before approving a report for printing.</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">{draft.draftWarnings?.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
    </details>
    {draft.arabicLevelSelectionAllowed && <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4">
      <input type="hidden" name="campaign" value={params.campaign} /><input type="hidden" name="student" value={params.student} />
      {keys.slice(0,100).map(key => <input key={key} type="hidden" name="quiz" value={key}/>)}
      <label className="block text-sm font-semibold">Abdul Badee class placement (preview only)
        <select name="arabicLevel" defaultValue={draft.arabicLevel ?? ""} className="mt-1 block rounded-lg border bg-white p-2">
          <option value="">Awaiting confirmation</option><option value="beginner">Beginner / Basic Arabic</option><option value="advanced">Advanced Arabic</option>
        </select>
      </label>
      <button className="rounded-xl border bg-white px-4 py-2 text-sm font-semibold">Update preview</button>
      <p className="w-full text-xs text-slate-600">This selection does not change a roster, enrolment, or official report record.</p>
    </form>}
    <section className="space-y-3 rounded-xl border bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Faculty review of this version</h2><Link className="text-sm underline" href={"/admin/term-reporting/faculty-review?"+new URLSearchParams({campaign:workspace.campaign.id})}>Manage reviewers</Link></div><p className="text-xs text-slate-600">Private version {revision.slice(0,10)}. Reviewer approval never publishes a report.</p>{teachers.map(teacher=>{const current=reviews.find(r=>r.teacherUserId===teacher.userId&&r.revision===revision),previous=reviews.find(r=>r.teacherUserId===teacher.userId);return <div key={teacher.userId} className="rounded-lg border bg-slate-50 p-3 text-sm"><p className="font-semibold">{teacher.user.firstName} {teacher.user.lastName} · {current?reviewLabel(current.decision):previous?"Changed since prior review":"Pending review"}</p>{(current??previous)?.notes&&<p className="mt-2 whitespace-pre-wrap break-words">{(current??previous)?.notes}</p>}</div>})}{!teachers.length&&<p className="text-sm text-slate-600">No active reviewers assigned.</p>}</section>
    <PrintPackPreview key={revision} sharedAttachment={duaGiftAttachment(workspace.campaign.id,workspace.campaign.term)} pdfPath={pdf} files={printFiles.map(file=>({key:file.key,label:file.label,theme:file.theme,kind:file.kind,pages:file.lastPage-file.firstPage+1}))}/>
    <section className="space-y-5 rounded-xl border bg-white p-5">
      <h2 className="font-bold">Original submitted teacher remarks</h2>
      <p className="text-sm text-slate-600">Review the submitted text against the printable preview. Confidential faculty feedback is excluded.</p>
      {draft.evaluations.map((evaluation, index) => <article key={evaluation.id ?? index} className="rounded-xl border p-5"><h3 className="mb-3 font-semibold">{evaluation.departmentLabel} · {evaluation.teacherName}</h3><p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{evaluation.remarks || "No remarks recorded."}</p></article>)}
    </section>
  </main>;
}
