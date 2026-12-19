import Link from "next/link";
import { AdminLoginModal } from "@/components/admin/AdminLoginModal";
import { CopyEvaluationLink } from "@/components/admin/CopyEvaluationLink";
import { getCurrentSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { adminEvaluationData } from "@/lib/term-evaluations/service";
import { evaluationCounts, filterEvaluations, type EvaluationFilters } from "@/lib/term-evaluations/reporting";
import { adminEvaluationPath, evaluationAnswers, evaluationQuestions } from "@/lib/term-evaluations/questionnaire";
import { changeEvaluationCampaign, createEvaluationTerm, remindEvaluationTeachers, reopenEvaluation, saveEvaluationCampaign } from "./actions";

const panel = "space-y-4 rounded-2xl border bg-white p-4 sm:p-6";
const button = "rounded-xl border bg-white px-4 py-2 text-sm font-semibold";
const field = "block w-full rounded-xl border bg-white p-2.5";
const pakistanDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });

function AnswerReview({ value }: { value: unknown }) {
  const answers = evaluationAnswers(value);
  return <dl className="grid gap-2 text-sm sm:grid-cols-2">
    {evaluationQuestions.map(question => <div key={question.key}><dt className="font-semibold">{question.title}</dt><dd>{answers[question.key] || "Unanswered"}</dd></div>)}
    {answers.homeworkPercentage && <div><dt className="font-semibold">Homework percentage</dt><dd>{answers.homeworkPercentage}% · {answers.homeworkBasis === "RECORDED_GRADES" ? "Recorded grades" : answers.homeworkBasis === "TEACHER_RUBRIC" ? "Teacher rubric" : "Basis pending"}</dd></div>}
    <div className="sm:col-span-2"><dt className="font-semibold">Teacher&apos;s Personal Remarks</dt><dd className="whitespace-pre-wrap break-words">{answers.remarks || "Unanswered"}</dd></div>
    {answers.facultyFeedback && <div className="rounded-xl bg-amber-50 p-3 sm:col-span-2"><dt className="font-semibold">Confidential faculty feedback</dt><dd className="whitespace-pre-wrap break-words">{answers.facultyFeedback}</dd></div>}
  </dl>;
}

export default async function AdminTermReporting({ searchParams }: { searchParams: Promise<EvaluationFilters & { campaign?: string; message?: string }> }) {
  if ((await getCurrentSession())?.user.role !== "ADMIN") return <AdminLoginModal returnTo="/admin/term-reporting" />;
  const params = await searchParams;
  const terms = await db.academicTerm.findMany({ orderBy: [{ isActive: "desc" }, { endDate: "desc" }], include: { evaluationCampaign: true } });
  const active = terms.find(term => term.evaluationCampaign?.id === params.campaign && params.campaign)
    ?? terms.find(term => term.evaluationCampaign?.status === "OPEN") ?? terms.find(term => term.evaluationCampaign);
  const campaign = active?.evaluationCampaign;
  const data = campaign ? await adminEvaluationData(campaign.id) : null;
  const rows = data?.rows ?? [];
  const filters = { programme: params.programme, teacher: params.teacher, class: params.class, student: params.student, status: params.status };
  const filtered = filterEvaluations(rows, filters);
  const totals = evaluationCounts(filtered);
  const query = new URLSearchParams();
  if (campaign) query.set("campaign", campaign.id);
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
  const programmes = [...new Map(rows.map(row => [row.programId, row.programme]))];
  const teachers = [...new Map(rows.map(row => [row.teacherId, row.teacherName]))];
  const classes = [...new Map(rows.flatMap(row => row.classes.map(item => [item.id, item.title] as const)))];
  const groups = Map.groupBy(filtered, row => row.studentId);
  const deadlineValue = campaign ? new Date(campaign.deadline.getTime() + 5 * 60 * 60 * 1000).toISOString().slice(0, 16) : undefined;

  return <div className="section-container space-y-5 py-6 text-[#22304a]">
    <div><Link href="/admin" className="text-sm underline">Admin dashboard</Link><h1 className="text-2xl font-bold">Term-End Reporting</h1></div>
    {params.message && <p role="status" className="rounded-xl bg-emerald-50 p-3">{params.message}</p>}
    <section className={panel}>
      <h2 className="text-lg font-semibold">Evaluation campaigns</h2>
      <form action={saveEvaluationCampaign} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <label>Academic term<select name="termId" className={field} required defaultValue={active?.id ?? terms[0]?.id}>
          {terms.map(term => <option key={term.id} value={term.id}>{term.title}{term.isActive ? " (current)" : ""}</option>)}
        </select></label>
        <label>Target date (Pakistan time)<input type="datetime-local" className={field} name="deadline" required defaultValue={deadlineValue} /></label>
        <button className={button} disabled={!terms.length}>Create campaign / save target date</button>
      </form>
      <details><summary className="cursor-pointer font-semibold">Add an academic term</summary>
        <form action={createEvaluationTerm} className="mt-3 grid items-end gap-3 sm:grid-cols-4">
          <label>Term name<input className={field} name="title" maxLength={120} required /></label>
          <label>Start date<input className={field} name="start" type="date" required /></label>
          <label>End date<input className={field} name="end" type="date" required /></label>
          <button className={button}>Add term</button>
        </form>
      </details>
      <nav aria-label="Campaigns" className="flex flex-wrap gap-2">{terms.flatMap(term => term.evaluationCampaign ? [
        <Link key={term.id} className={button} aria-current={term.id === active?.id ? "page" : undefined}
          href={adminEvaluationPath + "?campaign=" + encodeURIComponent(term.evaluationCampaign.id)}>{term.title} · {term.evaluationCampaign.status.toLowerCase()}</Link>,
      ] : [])}</nav>
      <p className="text-sm">The target date is for guidance. Submissions stay open until an administrator closes the campaign.</p>
      <CopyEvaluationLink />
      {campaign && <div className="flex flex-wrap items-center gap-3">
        <p>{active?.title} · {campaign.status.toLowerCase()} · Target {pakistanDate.format(campaign.deadline)} PKT</p>
        <form action={changeEvaluationCampaign}><input type="hidden" name="campaign" value={campaign.id} />
          <button className={button} name="status" value={campaign.status === "OPEN" ? "CLOSED" : "OPEN"}>{campaign.status === "OPEN" ? "Close evaluations" : "Publish to teachers"}</button>
        </form>
        {campaign.status === "OPEN" && <form action={remindEvaluationTeachers}><input type="hidden" name="campaign" value={campaign.id} /><button className={button}>Send pending reminders</button></form>}
      </div>}
    </section>
    {campaign && <section className={panel}>
      <h2 className="text-lg font-semibold">Evaluation responses</h2>
      <form method="get" className="grid gap-3 sm:grid-cols-3">
        <input type="hidden" name="campaign" value={campaign.id} />
        <label>Programme<select className={field} name="programme" defaultValue={filters.programme ?? ""}><option value="">All</option>{programmes.map(([id, value]) => <option key={id} value={id}>{value}</option>)}</select></label>
        <label>Teacher<select className={field} name="teacher" defaultValue={filters.teacher ?? ""}><option value="">All</option>{teachers.map(([id, value]) => <option key={id} value={id}>{value}</option>)}</select></label>
        <label>Class<select className={field} name="class" defaultValue={filters.class ?? ""}><option value="">All</option>{classes.map(([id, value]) => <option key={id} value={id}>{value}</option>)}</select></label>
        <label>Student<input className={field} name="student" defaultValue={filters.student ?? ""} /></label>
        <label>Status<select className={field} name="status" defaultValue={filters.status ?? ""}><option value="">All</option>{["SUBMITTED", "DRAFT", "WITHDRAWN", "PENDING"].map(item => <option key={item} value={item}>{item.toLowerCase()}</option>)}</select></label>
        <button className={button + " self-end"}>Apply filters</button>
      </form>
      <p>{totals.expected} expected · {totals.submitted} submitted · {totals.draft} draft · {totals.withdrawn} withdrawn · {totals.pending} pending, including replacements</p>
      <progress className="block w-full accent-[#22304a]" aria-label="Submitted evaluations" max={Math.max(1, totals.expected)} value={totals.submitted} />
      <a className="inline-block underline" href={"/api/admin/term-reporting/export?" + query}>Export submitted evaluations (CSV)</a>
      {!groups.size && <p>No assignments match these filters.</p>}
      {[...groups].map(([studentId, group]) => <details className="rounded-xl border p-3" key={studentId}>
        <summary className="cursor-pointer font-semibold">{group[0].studentName} · {group.filter(row => row.eligible && row.status === "SUBMITTED").length} submitted</summary>
        <div className="space-y-3 pt-3">{group.map(row => <article key={row.key} className="space-y-2 rounded-xl bg-slate-50 p-3">
          <h3 className="font-semibold">{row.programme} · {row.teacherName} · {row.status.toLowerCase()}{row.eligible ? "" : row.priorProgrammeResponse ? " · prior programme response (history)" : " · former assignment"}</h3>
          {row.classes.length > 0 && <p className="text-sm">{row.classes.map(item => item.title).join(", ")}</p>}
          {row.evaluation && <><p className="text-sm">Updated {pakistanDate.format(row.evaluation.updatedAt)} PKT</p>
            {row.status !== "WITHDRAWN" && <AnswerReview value={row.evaluation.answers} />}
            {row.evaluation.working !== null && <details><summary>Unsubmitted edits</summary><AnswerReview value={row.evaluation.working} /></details>}
            {row.eligible && !row.evaluation.reopened && <form action={reopenEvaluation}><input type="hidden" name="campaign" value={campaign.id} /><input type="hidden" name="evaluation" value={row.evaluation.id} /><button className={button}>Reopen evaluation</button></form>}
            {row.eligible && row.evaluation.reopened && <p>Reopened for the assigned teacher.</p>}
          </>}
        </article>)}</div>
      </details>)}
    </section>}
  </div>;
}
