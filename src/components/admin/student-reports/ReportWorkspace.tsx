import Link from "next/link";
import { duaGiftAttachment } from "@/lib/student-reports/dua-gift";
import { reportPacks } from "@/lib/student-reports/packs";
import { loadQuizCandidates, loadReportWorkspace } from "@/lib/student-reports/live-data";
import { assignFormerLearner, saveReportAssessments, saveReportPreparation } from "@/app/admin/term-reporting/report-actions";
import { departmentLabels } from "@/lib/student-reports/readiness";

const path = "/admin/term-reporting";
const panel = "space-y-4 rounded-2xl border bg-white p-4 sm:p-6";
const button = "inline-flex rounded-xl border px-3 py-2 text-sm font-semibold";
export async function ReportWorkspace({ campaign, selected }: { campaign?: string; selected: string[] }) {
  const workspace = await loadReportWorkspace(campaign);
  if (!workspace) return <section className={panel}>No evaluation campaign found. Select or create an academic term in Teacher Evaluations first.</section>;
  const candidates = await loadQuizCandidates(workspace);
  const keys = (selected.length ? selected : workspace.quizKeys).filter(key => candidates.some(candidate => candidate.key === key));
  const learners = workspace.learners;
  const gift = duaGiftAttachment(workspace.campaign.id, workspace.campaign.term);
  return <>
    <section className={panel}>
      <div><h2 className="text-xl font-bold">Student report preparation</h2><p className="text-sm text-slate-600">{workspace.campaign.term.title} · Current eligible learner records, not a frozen historical roster.</p></div>
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">Private draft previews only. Review the Arabic class assignments, questionnaire gaps, approved assessments and departmental packs before final production. Existing submissions and points are unchanged.</div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Eligible learners", learners.length],
          ["Review coverage complete", learners.filter(student => student.complete).length],
          ["Partial or conflicting", learners.filter(student => !student.complete).length],
          ["Excluded from drafts", workspace.settingsLearners.filter(student => student.excluded).length],
        ].map(([label, value]) => <div key={label} className="rounded-xl border bg-slate-50 p-3"><div className="text-2xl font-bold">{value}</div><div className="text-sm">{label}</div></div>)}
      </div>
      <Link prefetch={false} className={button+" bg-[#214b4b] text-white"} href={path+"/report-gallery?"+new URLSearchParams({campaign:workspace.campaign.id})}>All Student Reports Preview</Link>
      <Link prefetch={false} className={button+" bg-[#214b4b] text-white"} href={path+"/faculty-review?"+new URLSearchParams({campaign:workspace.campaign.id})}>Faculty review &amp; approval</Link>
      <Link prefetch={false} className={button+" bg-[#214b4b] text-white"} href={path+"/pakistan-print-pack?"+new URLSearchParams({campaign:workspace.campaign.id})}>Pakistan Print Pack</Link>
      <p className="text-xs text-slate-600">Select students, verify current report versions and export an approved watermark-free printing ZIP. No parent or student publication.</p>
      <Link prefetch={false} className={button} href={path+"/data-gaps?"+new URLSearchParams({campaign:workspace.campaign.id})}>Review missing records by learner</Link>
      {gift && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#c8d9c9] bg-[#f2f7f1] p-4">
        <div className="space-y-1"><h3 className="font-semibold text-[#214b4b]">Shared print attachment: Dua gift</h3><p className="text-sm text-slate-700">Included alongside every learner's report pack, independently of programme. {gift.description}.</p><p className="text-xs text-slate-600">Print one double-sided A4 sheet per learner, flipping on the long edge. Print separately from the report booklets.</p></div>
        <div className="flex flex-wrap gap-2"><a className={button+" bg-white"} href={gift.pdfPath} target="_blank" rel="noopener noreferrer">Preview dua PDF</a><a className={button+" bg-[#214b4b] text-white"} href={gift.pdfPath+"&download=1"}>Download shared print file</a></div>
      </div>}
      {workspace.excluded.length > 0 && <p className="text-sm">Excluded inactive or test-labelled profiles from the current preparation list: {workspace.excluded.length}. No records deleted.</p>}
      <form action={saveReportPreparation} className="space-y-3">
      <input type="hidden" name="campaign" value={workspace.campaign.id} />
      <p className="text-sm text-slate-600">Adjust report departments, Arabic teacher and class level without changing teaching or enrolment records. Save before opening previews.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-slate-50"><tr><th className="p-2">Learner</th><th className="p-2">Required departmental reviews</th><th className="p-2">Preparation status</th><th className="p-2">Draft settings</th><th className="p-2">Draft</th></tr></thead>
          <tbody>{workspace.settingsLearners.map(student => {
            const query = new URLSearchParams({ campaign: workspace.campaign.id, student: student.id });
            keys.forEach(key => query.append("quiz", key));
            return <tr key={student.id} className="border-b align-top">
              <td className="p-2 font-semibold">{student.name}<input type="hidden" name={"learner:" + student.id} value="1" /></td>
              <td className="space-y-2 p-2">{student.coverage.map(c => <div key={c.department}>
                <div className="font-semibold">{departmentLabels[c.department]}</div>
                {c.assigned.length ? c.assigned.map(row => <div key={row.key} className="text-xs text-slate-600">{row.teacherName}: {row.status.toLowerCase()}{row.classes.length ? " · " + row.classes.map(item => item.title).join(", ") : ""}</div>) : <div className="text-xs text-amber-800">No designated teacher assignment found</div>}
                {c.conflict && <div className="text-xs font-semibold text-amber-800">Confirm intended teacher / class</div>}
              </div>)}</td>
              <td className="p-2">{student.complete ? <span className="font-semibold text-emerald-800">Reviews complete</span> : <span className="font-semibold text-amber-800">{student.submitted}/{student.coverage.length} departments submitted</span>}</td>
              <td className="space-y-2 p-2">
                <fieldset><legend className="text-xs font-semibold">Report departments</legend>{student.original.map(c => <label key={c.department} className="block text-xs"><input type="checkbox" name={"scope:" + student.id} value={c.department} defaultChecked={student.coverage.some(row => row.department === c.department)} /> {departmentLabels[c.department]}</label>)}</fieldset>
                {student.original.some(c => c.department === "arabic") && <>
                  <label className="block text-xs">Arabic teacher<select aria-label={student.name + " Arabic teacher"} name={"arabicTeacher:" + student.id} defaultValue={student.saved?.arabicTeacherId ?? ""} className="block max-w-full rounded border p-1"><option value="">Roster default</option>{Array.from(new Map(student.original.find(c => c.department === "arabic")?.assigned.map(row => [row.teacherId,row.teacherName]) ?? [])).map(([id,name]) => <option key={id} value={id}>{name}</option>)}</select></label>
                  <label className="block text-xs">Arabic level<select aria-label={student.name + " Arabic level"} name={"arabicLevel:" + student.id} defaultValue={student.saved?.arabicLevel ?? ""} className="block max-w-full rounded border p-1"><option value="">Not applicable / pending</option><option value="beginner">Basic / Beginner</option><option value="advanced">Advanced</option></select></label>
                </>}
                <label className="block text-xs"><input type="checkbox" aria-label={"Exclude " + student.name} name={"exclude:" + student.id} defaultChecked={student.excluded} /> Exclude from drafts</label>
              </td>
              <td className="p-2">{student.excluded ? <span className="text-xs text-slate-500">Excluded</span> : student.coverage.length ? <div className="flex flex-wrap gap-2"><Link prefetch={false} className={button+" bg-[#214b4b] text-white"} href={path+"/report-gallery?"+new URLSearchParams({campaign:workspace.campaign.id,student:student.id})}>Whole report</Link><Link prefetch={false} className={button} href={path + "/student-draft?" + query.toString()}>Review draft</Link></div> : <span className="text-xs text-slate-500">No report scope</span>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <button className="rounded-xl bg-[#214b4b] px-4 py-2 font-semibold text-white">Save draft settings</button>
      </form>
    </section>
    <section className={panel}>
      <h2 className="text-xl font-bold">Assessment evidence selection</h2>
      <p className="text-sm text-slate-600">Select authentic assessments and save them for all private drafts. Exclude practice, staff tests and duplicate runs. Participation uses the current teacher roster when the quiz teacher matches a designated assignment, otherwise the current department. These are not historical class registers. Verify the actual class before selecting. Empty live runs are omitted. Only fully marked, unambiguous attempts contribute marks; missing or inconsistent evidence is not a zero.</p>
      <form action={saveReportAssessments} className="space-y-3">
        <input type="hidden" name="tab" value="student-reports" /><input type="hidden" name="campaign" value={workspace.campaign.id} />
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b bg-slate-50"><tr><th className="p-2">Use</th><th className="p-2">Assessment / session</th><th className="p-2">Department</th><th className="p-2">Participation</th><th className="p-2">Unambiguous marks</th></tr></thead>
        <tbody>{candidates.map(candidate => <tr key={candidate.key} className="border-b">
          <td className="p-2"><input aria-label={"Select " + candidate.title + " " + candidate.date} type="checkbox" name="quiz" value={candidate.key} defaultChecked={keys.includes(candidate.key)} /></td>
          <td className="p-2"><div className="font-semibold">{candidate.title}</div><div className="text-xs text-slate-600">{candidate.type} · {candidate.date}</div>{/test|demo|practice|trial/i.test(candidate.title) && <div className="text-xs text-amber-800">Check purpose before use</div>}</td>
          <td className="p-2">{candidate.programme}{candidate.teacher && <div className="text-xs text-slate-600">{candidate.teacher}</div>}</td><td className="p-2">{candidate.classEligible ? <><div>{candidate.classParticipants}/{candidate.classEligible} teacher roster</div><div className="text-xs text-slate-600">{candidate.participants} total departmental participants</div></> : <>{candidate.participants}/{candidate.eligible} department</>}</td><td className="p-2">{candidate.scores.length}</td>
        </tr>)}</tbody></table></div>
        {!candidates.length && <p className="text-sm">No candidate portal assessments in the term window.</p>}
        <button className="rounded-xl bg-[#214b4b] px-4 py-2 font-semibold text-white">Save assessment selections ({keys.length} selected)</button>
      </form>
    </section>
    <section className={panel}>
      <h2 className="text-xl font-bold">Departmental print files</h2>
      <p className="text-sm text-slate-600">Upload approved class-level reports and planners once for the term. Matching reports and planners form one departmental booklet alongside each individual report in the printing ZIP. Never upload named individual assessment sheets.</p>
      <div className="grid gap-3 sm:grid-cols-2">{reportPacks.map(pack => {
        const document=workspace.documents.find(row=>row.packKey===pack.key);
        return <form key={pack.key} action={path+"/documents"} method="post" encType="multipart/form-data" className="space-y-2 rounded-xl border p-3">
          <input type="hidden" name="campaign" value={workspace.campaign.id}/><input type="hidden" name="pack" value={pack.key}/>
          <div className="font-semibold text-sm">{pack.label}</div>
          <div className="text-xs text-slate-600">{document ? document.fileName+" · "+document.pageCount+" pages" : "PDF not uploaded"}</div>
          <input type="file" name="pdf" accept="application/pdf,.pdf" required aria-label={pack.label} className="block max-w-full text-xs"/>
          <label className="block text-xs"><input type="checkbox" name="confirmed" value="yes" required/> Approved class-level document, no other learners' individual marks or remarks.</label>
          <button className={button}>{document?"Replace private PDF":"Upload private PDF"}</button>
        </form>;
      })}</div>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b bg-slate-50"><tr><th className="p-2">Department / teacher</th><th className="p-2">Pack matching rule</th></tr></thead><tbody>
        {[
          ["Arabic · Abdul Badee", "Beginner/basic Arabic pack for the confirmed beginner roster; advanced pack only for a confirmed advanced learner."],
          ["Arabic · Abubakar Sadique", "Approved class learning report and next-term planner."],
          ["Arabic · Afira Tahir", "Approved class learning report and next-term planner. Separate individual marks from shared class assessment documents."],
          ["Seerah · Mehran Raziq", "Seerah report and planner for enrolled learners."],
          ["Leadership · Javeria Khuram", "Leadership & Life Skills report and planner for enrolled learners."],
          ["Community Building", "Brief January–June planned focus included in individual reports."],
        ].map(([label, rule]) => <tr key={label} className="border-b"><td className="p-2 font-semibold">{label}</td><td className="p-2">{rule}</td></tr>)}
      </tbody></table></div>
    </section>
    <section className={panel}>
      <h2 className="text-xl font-bold">Former learner review candidates</h2>
      <p className="text-sm text-slate-600">Potential historical participants outside current eligibility. Verify identity, term participation and the appropriate reviewing teacher. Assign or reassign a pending questionnaire here. Saved responses remain locked to their original teacher. These campaign-only assignments do not restore enrolments.</p>
      {workspace.former.length ? <ul className="divide-y">{workspace.former.map(student => <li key={student.id} className="py-3 space-y-2"><span className="font-semibold">{student.name}</span><div className="text-sm text-slate-600">{student.programmes.join(" · ")}</div>
        <form action={assignFormerLearner} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="campaign" value={workspace.campaign.id}/><input type="hidden" name="student" value={student.id}/>
          {student.scopes.map(department => {
            const assigned = student.assignments.find(row => row.department === department);
            const choices = student.choices.filter(row => row.department === department);
            const locked = student.lockedDepartments.includes(department);
            return <label key={department} className="text-xs font-semibold">{departmentLabels[department]}
              <input type="hidden" name={"previous:" + department} value={assigned?.teacherId ?? ""}/>
              <select aria-label={student.name + " historical " + department} name={department} defaultValue={assigned?.teacherId ?? ""} disabled={locked || workspace.campaign.status !== "OPEN"} className="block rounded border p-2"><option value="" disabled={Boolean(assigned)}>Not assigned yet</option>{assigned && !choices.some(choice => choice.teacherId === assigned.teacherId) && <option value={assigned.teacherId}>Current assigned teacher (unavailable)</option>}{choices.map(choice => <option key={choice.teacherId} value={choice.teacherId}>{choice.name}</option>)}</select>
            </label>;
          })}
          <button disabled={workspace.campaign.status !== "OPEN" || student.scopes.every(department => student.lockedDepartments.includes(department))} className={button}>Assign historical questionnaires</button>
        </form>
      </li>)}</ul> : <p>No former learner candidates located from the retained enrolment records.</p>}
    </section>
  </>;
}
