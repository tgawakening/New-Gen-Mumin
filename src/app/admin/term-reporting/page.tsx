import Link from "next/link";
import { ReportWorkspace } from "@/components/admin/student-reports/ReportWorkspace";
import { StudentReportPreview } from "@/components/admin/student-reports/StudentReportPreview";
import { AdminLoginModal } from "@/components/admin/AdminLoginModal";
import { CopyEvaluationLink } from "@/components/admin/CopyEvaluationLink";
import { getCurrentSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { adminEvaluationData, type AdminEvaluationRow } from "@/lib/term-evaluations/service";
import { evaluationCounts, filterEvaluations, groupEvaluationsByStudent, groupEvaluationsByTeacher, type EvaluationFilters } from "@/lib/term-evaluations/reporting";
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

type ReportView = "teachers" | "students";
function ReportingTabs({ reports, campaign }: { reports: boolean; campaign?: string }) {
  const query = new URLSearchParams();
  if (campaign) query.set("campaign", campaign);
  const evaluationHref = adminEvaluationPath + (query.size ? "?" + query.toString() : "");
  query.set("tab", "student-reports");
  const reportsHref = adminEvaluationPath + "?" + query.toString();
  return <nav aria-label="Term-End Reporting sections" className="flex flex-wrap gap-2">
    <Link className={tabClass(!reports)} aria-current={!reports ? "page" : undefined} href={evaluationHref}>Teacher Evaluations</Link>
    <Link className={tabClass(reports)} aria-current={reports ? "page" : undefined} href={reportsHref}>Student Reports</Link>
  </nav>;
}

type ResponseContext = { campaignId: string; view: ReportView; filters: EvaluationFilters };
type ProgrammeGroup = ReturnType<typeof groupEvaluationsByTeacher>[number]["programmes"][number];
const tabClass = (active: boolean) => "rounded-xl border px-4 py-2 text-sm font-semibold transition " + (active ? "border-[#22304a] bg-[#22304a] text-white" : "border-slate-200 bg-white text-[#22304a] hover:bg-slate-50");

function ResponseStatus({ row }: { row: AdminEvaluationRow }) {
  const styles = !row.eligible ? "bg-slate-200 text-slate-700"
    : row.status === "SUBMITTED" ? "bg-emerald-100 text-emerald-800"
      : row.status === "DRAFT" ? "bg-amber-100 text-amber-800"
        : row.status === "WITHDRAWN" ? "bg-rose-100 text-rose-800" : "bg-slate-100 text-slate-700";
  const label = row.status === "WITHDRAWN" ? "Pending replacement" : row.status.toLowerCase();
  return <span className={"rounded-full px-2.5 py-1 text-xs font-semibold capitalize " + styles}>{label}{!row.eligible ? " · history" : ""}</span>;
}

function EvaluationResponse({ row, context }: { row: AdminEvaluationRow; context: ResponseContext }) {
  return <article className="space-y-2 rounded-xl bg-slate-50 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{row.programme} · {row.teacherName}</h3><ResponseStatus row={row} />
    </div>
    {!row.eligible && <p className="text-sm text-slate-600">{row.priorProgrammeResponse ? "Prior programme response (history)" : "Former assignment"}{row.historicalProgramme ? " · Original course: " + row.historicalProgramme : ""}</p>}
    {row.classes.length > 0 && <p className="text-sm">{row.classes.map(item => item.title).join(", ")}</p>}
    {row.evaluation && <>
      {row.evaluation.submittedAt && <p className="text-sm">Submitted {pakistanDate.format(row.evaluation.submittedAt)} PKT</p>}
      <p className="text-sm">Updated {pakistanDate.format(row.evaluation.updatedAt)} PKT</p>
      {row.status !== "WITHDRAWN" && <AnswerReview value={row.evaluation.answers} />}
      {row.evaluation.working !== null && <details><summary>Unsubmitted edits</summary><AnswerReview value={row.evaluation.working} /></details>}
      {row.eligible && !row.evaluation.reopened && <form action={reopenEvaluation}>
        <input type="hidden" name="campaign" value={context.campaignId} /><input type="hidden" name="evaluation" value={row.evaluation.id} />
        <input type="hidden" name="view" value={context.view} />
        {Object.entries(context.filters).filter(([, value]) => value).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
        <button className={button}>Reopen evaluation</button>
      </form>}
      {row.eligible && row.evaluation.reopened && <p>Reopened for the assigned teacher.</p>}
    </>}
    {!row.evaluation && <p className="text-sm text-slate-600">No evaluation submitted yet.</p>}
  </article>;
}

function ProgrammeResponses({ programme, context }: { programme: ProgrammeGroup; context: ResponseContext }) {
  const totals = evaluationCounts(programme.rows);
  return <section className="space-y-3 rounded-xl border border-slate-200 p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-semibold">{programme.name}</h4>
      <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold">{totals.submitted}/{totals.expected} submitted</span>
    </div>
    <p className="text-xs text-slate-600">{totals.draft} draft · {totals.pending} pending, including replacements{programme.rows.some(row => !row.eligible) ? " · includes historical responses" : ""}</p>
    <div className="divide-y divide-slate-100">{programme.rows.map(row => <details key={row.key} className="py-2">
      <summary className="cursor-pointer rounded-lg px-1 py-1">
        <span className="inline-flex w-[calc(100%_-_1.4rem)] flex-wrap items-center justify-between gap-2 align-middle"><span className="font-semibold">{row.studentName}</span><ResponseStatus row={row} /></span>
      </summary>
      <div className="pt-2"><EvaluationResponse row={row} context={context} /></div>
    </details>)}</div>
  </section>;
}

export default async function AdminTermReporting({ searchParams }: { searchParams: Promise<EvaluationFilters & { campaign?: string; message?: string; view?: string; tab?: string; quiz?: string | string[] }> }) {
  const session = await getCurrentSession();
  if (session?.user.role !== "ADMIN" || session.user.status !== "ACTIVE") return <AdminLoginModal returnTo="/admin/term-reporting" />;
  const params = await searchParams;
  // Private read-only report preparation, separate from the fictional demo.
  if (params.tab === "student-reports") return <div className="section-container space-y-5 py-6 text-[#22304a]">
    <div><Link href="/admin" className="text-sm underline">Admin dashboard</Link><h1 className="text-2xl font-bold">Term-End Reporting</h1></div>
    <ReportingTabs reports campaign={params.campaign} />
    {params.message && <p role="status" className="rounded-xl bg-emerald-50 p-3">{params.message}</p>}
    <ReportWorkspace campaign={params.campaign} selected={(Array.isArray(params.quiz) ? params.quiz : params.quiz ? [params.quiz] : []).slice(0,100)} />
    <details className="rounded-2xl border bg-white p-4"><summary className="cursor-pointer font-semibold">Fictional report template reference</summary><StudentReportPreview /></details>
  </div>;
  const terms = await db.academicTerm.findMany({ orderBy: [{ isActive: "desc" }, { endDate: "desc" }], include: { evaluationCampaign: true } });
  const active = terms.find(term => term.evaluationCampaign?.id === params.campaign && params.campaign)
    ?? terms.find(term => term.evaluationCampaign?.status === "OPEN") ?? terms.find(term => term.evaluationCampaign);
  const campaign = active?.evaluationCampaign;
  const data = campaign ? await adminEvaluationData(campaign.id) : null;
  const rows = data?.rows ?? [];
  const view: ReportView = params.view === "students" ? "students" : "teachers";
  const filters = { programme: params.programme, teacher: params.teacher, class: params.class, student: params.student, status: params.status };
  const filtered = filterEvaluations(rows, filters);
  const totals = evaluationCounts(filtered);
  const query = new URLSearchParams();
  if (campaign) query.set("campaign", campaign.id);
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
  query.set("view", view);
  const teacherTabs = groupEvaluationsByTeacher(rows);
  const allTotals = evaluationCounts(rows);
  const selectedRows = view === "teachers" && filters.teacher ? rows.filter(row => row.teacherId === filters.teacher) : rows;
  const programmes = [...new Map(selectedRows.map(row => [row.programId, row.programme]))].sort((a, b) => a[1].localeCompare(b[1]));
  const classes = [...new Map(selectedRows.flatMap(row => row.classes.map(item => [item.id, item.title] as const)))].sort((a, b) => a[1].localeCompare(b[1]));
  const teachers = groupEvaluationsByTeacher(filtered);
  const students = groupEvaluationsByStudent(filtered);
  function reportHref(overrides: Partial<EvaluationFilters & { view: ReportView }>) {
    const next = new URLSearchParams(query);
    for (const [key, value] of Object.entries(overrides)) {
      if (value) next.set(key, value); else next.delete(key);
    }
    return adminEvaluationPath + "?" + next.toString();
  }
  const deadlineValue = campaign ? new Date(campaign.deadline.getTime() + 5 * 60 * 60 * 1000).toISOString().slice(0, 16) : undefined;

  return <div className="section-container space-y-5 py-6 text-[#22304a]">
    <div><Link href="/admin" className="text-sm underline">Admin dashboard</Link><h1 className="text-2xl font-bold">Term-End Reporting</h1></div>
    <ReportingTabs reports={false} campaign={campaign?.id} />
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Evaluation responses</h2>
        <nav aria-label="Response grouping" className="flex flex-wrap gap-2">
          <Link scroll={false} className={tabClass(view === "teachers")} aria-current={view === "teachers" ? "page" : undefined} href={reportHref({ view: "teachers", teacher: "", programme: "", class: "" })}>By teacher</Link>
          <Link scroll={false} className={tabClass(view === "students")} aria-current={view === "students" ? "page" : undefined} href={reportHref({ view: "students", teacher: "", programme: "", class: "" })}>By student</Link>
        </nav>
      </div>
      {view === "teachers" && <nav aria-label="Teacher evaluation tabs" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        <Link scroll={false} className={tabClass(!filters.teacher) + " flex flex-col items-start gap-1 text-left"} aria-current={!filters.teacher ? "page" : undefined} href={reportHref({ teacher: "", programme: "", class: "" })}>
          <span>All teachers</span><span className="text-xs opacity-85">{allTotals.submitted}/{allTotals.expected} submitted</span>
        </Link>
        {teacherTabs.map(teacher => {
          const count = evaluationCounts(teacher.rows);
          const names = [...new Set(teacher.programmes.filter(programme => programme.rows.some(row => row.eligible)).map(programme => programme.name))];
          return <Link key={teacher.id} scroll={false} className={tabClass(filters.teacher === teacher.id) + " flex flex-col items-start gap-1 text-left"} aria-current={filters.teacher === teacher.id ? "page" : undefined} href={reportHref({ teacher: teacher.id, programme: "", class: "" })}>
            <span>{teacher.name}</span><span className="text-xs opacity-85">{names.join(" · ") || "Historical responses"}</span><span className="text-xs opacity-85">{count.submitted}/{count.expected} submitted</span>
          </Link>;
        })}
      </nav>}
      <form method="get" className="grid gap-3 sm:grid-cols-3">
        <input type="hidden" name="campaign" value={campaign.id} />
        <input type="hidden" name="view" value={view} />
        {view === "teachers" && <input type="hidden" name="teacher" value={filters.teacher ?? ""} />}
        <label>Programme<select className={field} name="programme" defaultValue={filters.programme ?? ""}><option value="">All</option>{programmes.map(([id, value]) => <option key={id} value={id}>{value}</option>)}</select></label>
        {view === "students" && <label>Teacher<select className={field} name="teacher" defaultValue={filters.teacher ?? ""}><option value="">All</option>{teacherTabs.map(teacher => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></label>}
        <label>Class<select className={field} name="class" defaultValue={filters.class ?? ""}><option value="">All</option>{classes.map(([id, value]) => <option key={id} value={id}>{value}</option>)}</select></label>
        <label>Student<input className={field} name="student" defaultValue={filters.student ?? ""} /></label>
        <label>Status<select className={field} name="status" defaultValue={filters.status ?? ""}><option value="">All</option>{["SUBMITTED", "DRAFT", "WITHDRAWN", "PENDING"].map(item => <option key={item} value={item}>{item.toLowerCase()}</option>)}</select></label>
        <div className="flex flex-wrap items-end gap-2"><button className={button}>Apply filters</button><Link scroll={false} className={button} href={reportHref({ programme: "", class: "", student: "", status: "", ...(view === "students" ? { teacher: "" } : {}) })}>Reset filters</Link></div>
      </form>
      <p>{totals.expected} expected · {totals.submitted} submitted · {totals.draft} draft · {totals.withdrawn} withdrawn · {totals.pending} pending, including replacements</p>
      <progress className="block w-full accent-[#22304a]" aria-label="Submitted evaluations" max={Math.max(1, totals.expected)} value={totals.submitted} />
      <a className="inline-block underline" href={"/api/admin/term-reporting/export?" + query}>Export submitted evaluations (CSV)</a>
      {!filtered.length && <p>No assignments match these filters.</p>}
      {view === "teachers" && teachers.map(teacher => {
        const count = evaluationCounts(teacher.rows);
        const context: ResponseContext = { campaignId: campaign.id, filters, view };
        const content = <div className="space-y-3">{teacher.programmes.map(programme => <ProgrammeResponses key={programme.id} programme={programme} context={context} />)}</div>;
        return filters.teacher ? <section key={teacher.id} className="space-y-3">
          <h3 className="text-base font-semibold">{teacher.name} · {count.submitted}/{count.expected} submitted</h3>{content}
        </section> : <details key={teacher.id} className="rounded-xl border p-3 sm:p-4">
          <summary className="cursor-pointer">
            <span className="inline-flex w-[calc(100%_-_1.4rem)] flex-wrap items-center justify-between gap-2 align-middle">
              <span><span className="block font-semibold">{teacher.name}</span><span className="text-xs text-slate-600">{teacher.programmes.map(programme => programme.name).join(" · ")}</span></span>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold">{count.submitted}/{count.expected} submitted</span>
            </span>
          </summary>
          <div className="pt-3">{content}</div>
        </details>;
      })}
      {view === "students" && students.map(student => <details className="rounded-xl border p-3" key={student.id}>
        <summary className="cursor-pointer font-semibold">{student.name} · {student.rows.filter(row => row.eligible && row.status === "SUBMITTED").length} submitted</summary>
        <div className="space-y-3 pt-3">{student.rows.map(row => <EvaluationResponse key={row.key} row={row} context={{ campaignId: campaign.id, filters, view }} />)}</div>
      </details>)}
    </section>}
  </div>;
}

