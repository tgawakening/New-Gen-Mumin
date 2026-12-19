"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { updateTermEvaluation } from "@/app/teacher/term-evaluations/actions";
import { emptyEvaluation, evaluationQuestions, isPendingEvaluation, nextOutstandingEvaluation, remarksPrompt, universalEvaluationProgramId, validateEvaluation, type EvaluationAnswers } from "@/lib/term-evaluations/questionnaire";
import type { TeacherEvaluationRow } from "@/lib/term-evaluations/service";

const field = "w-full rounded-xl border border-slate-300 bg-white p-2.5";
const button = "rounded-xl border bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50";
const primary = "rounded-xl bg-[#22304a] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
type SaveAction = "draft" | "submit" | "withdraw";

export function TermEvaluationWorkspace({ campaignId, term, deadline, initialRows }: {
  campaignId: string; term: string; deadline: string; initialRows: TeacherEvaluationRow[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState(initialRows);
  const [selected, setSelected] = useState("");
  const [answers, setAnswers] = useState<EvaluationAnswers>(emptyEvaluation);
  const [query, setQuery] = useState("");
  const [programme, setProgramme] = useState("");
  const [classId, setClassId] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const saving = useRef(false);
  const formHeading = useRef<HTMLHeadingElement>(null);
  const active = rows.find(row => row.key === selected);
  const universal = rows.length > 0 && rows.every(row => row.programId === universalEvaluationProgramId);
  const dirty = Boolean(active && Object.keys(answers).some(key => answers[key as keyof EvaluationAnswers] !== active.answers[key as keyof EvaluationAnswers]));
  const visible = rows.filter(row => (!programme || row.programId === programme) &&
    (!classId || row.classes.some(item => item.id === classId)) && row.studentName.toLowerCase().includes(query.trim().toLowerCase()));
  const programmes = [...new Map(rows.map(row => [row.programId, row.programme]))];
  const classes = [...new Map(rows.filter(row => !programme || row.programId === programme).flatMap(row => row.classes.map(item => [item.id, item.title] as const)))];
  const completed = rows.filter(row => row.status === "SUBMITTED").length;
  const drafts = rows.filter(row => row.status === "DRAFT").length;
  const currentIndex = visible.findIndex(row => row.key === selected);

  function open(row?: TeacherEvaluationRow) {
    setSelected(row?.key ?? "");
    setAnswers(row?.answers ?? emptyEvaluation);
    setError("");
    if (row) requestAnimationFrame(() => { formHeading.current?.focus(); formHeading.current?.scrollIntoView({ block: "start" }); });
  }

  function navigate(row?: TeacherEvaluationRow) {
    if (saving.current || (dirty && !window.confirm("Leave this evaluation and discard your unsaved changes?"))) return;
    setNotice("");
    open(row);
  }

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save(action: SaveAction, next = false) {
    if (!active?.editable || saving.current) return;
    const invalid = action === "submit" ? validateEvaluation(answers, true) : null;
    if (invalid) { setError(invalid); return; }
    if (action === "withdraw" && !window.confirm("Withdraw this evaluation? Its history will be retained and a replacement can be submitted.")) return;
    const sent = action === "withdraw" ? emptyEvaluation : answers;
    saving.current = true;
    setBusy(true);
    setError("");
    setNotice("Saving…");
    try {
      const response = await updateTermEvaluation({ campaignId, key: active.key, version: active.version, action, answers: sent });
      if (!response.result) throw new Error(response.error);
      const result = response.result;
      // Match the server's normalization while preserving any edits typed during autosave.
      const saved = Object.fromEntries(Object.entries(sent).map(([key, value]) => [key, value.trim()])) as EvaluationAnswers;
      setAnswers(current => current === sent || action === "withdraw" ? saved : current);
      setRows(current => current.map(row => row.key === active.key ? { ...row, ...result, answers: saved } : row));
      setNotice(action === "submit" ? "Evaluation submitted." : action === "withdraw" ? "Evaluation withdrawn. A replacement is pending." : "Draft saved.");
      // Refresh the task-driven navigation indicator without resetting the open form.
      if ((action === "submit" && completed === 0) || (action === "withdraw" && active.status === "SUBMITTED" && completed === 1)) router.refresh();
      if (action === "submit" && next) {
        const nextRow = nextOutstandingEvaluation(rows, visible, active.key);
        if (nextRow) { open(nextRow); return; }
        setNotice("Evaluation submitted. No pending learners remain available.");
      }
    } catch (caught) {
      setNotice("");
      setError(caught instanceof Error ? caught.message : "Save failed. Try again.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!dirty || !active?.editable || busy || error) return;
    const timeout = window.setTimeout(() => { void save("draft"); }, 1000);
    return () => window.clearTimeout(timeout);
  // The latest render supplies the current answers and server version.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, active, dirty, busy, error]);

  const update = (key: keyof EvaluationAnswers, value: string) => {
    setAnswers(current => ({ ...current, [key]: value }));
    setError("");
  };

  return <div className="space-y-5">
    <section className="space-y-3 rounded-2xl border bg-white p-5">
      <h2 className="text-lg font-semibold">{term}</h2>
      <p>Submission target: {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }).format(new Date(deadline))} PKT. Submissions remain available until the campaign is closed.</p>
      <p>{rows.length} assigned · {completed} submitted · {drafts} drafts · {rows.filter(isPendingEvaluation).length} pending</p>
      <progress className="block w-full accent-[#22304a]" aria-label="Evaluation completion" value={completed} max={Math.max(1, rows.length)} />
      {universal && <p className="text-sm text-slate-600">Complete one evaluation per learner enrolled in the Seerah programme.</p>}
      <div className={universal ? "grid gap-3" : "grid gap-3 sm:grid-cols-3"}>
        <label>Student search<input className={field} value={query} onChange={event => setQuery(event.target.value)} /></label>
        {!universal && <><label>Programme<select className={field} value={programme} onChange={event => { setProgramme(event.target.value); setClassId(""); }}><option value="">All programmes</option>{programmes.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
        <label>Class<select className={field} value={classId} onChange={event => setClassId(event.target.value)}><option value="">All classes</option>{classes.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label></>}
      </div>
      <ul className="divide-y">{visible.map(row => <li key={row.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <div><strong>{row.studentName}</strong><p className="text-sm text-slate-600">{row.programme} · {row.status === "WITHDRAWN" ? "Pending replacement" : row.status.toLowerCase()}</p></div>
        <button type="button" className={button} disabled={busy} onClick={() => navigate(row)}>{row.status === "SUBMITTED" ? row.editable ? "View / Edit" : "View" : row.status === "DRAFT" ? "Continue" : row.editable ? "Start" : "View"}</button>
      </li>)}</ul>
      {!visible.length && <p>No assigned evaluations match these filters.</p>}
    </section>
    {active && <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-6">
      <div className="flex flex-wrap justify-between gap-3"><div><h2 ref={formHeading} tabIndex={-1} className="text-xl font-semibold">{active.studentName}</h2><p>{active.programme}{!universal && <> · {active.classes.map(item => item.title).join(", ") || "Programme roster"}</>}</p></div><button type="button" className={button} disabled={busy} onClick={() => navigate()}>Close</button></div>
      {!active.editable && <p>This evaluation is read-only. An administrator can reopen an existing evaluation.</p>}
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save("submit"); }}>
        <fieldset disabled={!active.editable || busy} className="grid gap-3 sm:grid-cols-2">
          {evaluationQuestions.map((question, index) => <fieldset key={question.key} className="space-y-2 rounded-xl border p-3">
            <legend className="px-1 font-semibold">Q{index + 1}. {question.title}</legend><p className="text-sm">{question.prompt}</p>
            {question.options.map(option => <label key={option} className="flex cursor-pointer items-start gap-2 rounded-lg bg-slate-50 px-2 py-2 text-sm">
              <input type="radio" name={question.key} value={option} checked={answers[question.key] === option} onChange={() => update(question.key, option)} className="mt-0.5" />{option}
            </label>)}
          </fieldset>)}
          <label>Homework percentage (optional)<input type="number" min={0} max={100} step="0.01" className={field} value={answers.homeworkPercentage} onChange={event => update("homeworkPercentage", event.target.value)} /></label>
          <label>Assessment basis<select className={field} value={answers.homeworkBasis} onChange={event => update("homeworkBasis", event.target.value)}><option value="">Choose a basis if providing a percentage</option><option value="RECORDED_GRADES">Recorded grades</option><option value="TEACHER_RUBRIC">Teacher assessment rubric</option></select></label>
          <label className="sm:col-span-2"><strong>Q5. Teacher&apos;s Personal Remarks</strong><span className="block text-sm">{remarksPrompt}</span><textarea className={field} rows={3} maxLength={3000} placeholder="Aim for 30–50 words" value={answers.remarks} onChange={event => update("remarks", event.target.value)} /></label>
          <label className="sm:col-span-2">Confidential faculty feedback (optional)<textarea className={field} rows={2} maxLength={3000} value={answers.facultyFeedback} onChange={event => update("facultyFeedback", event.target.value)} /></label>
        </fieldset>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <p role="status" className="text-sm text-slate-600">{notice || (dirty ? "Unsaved changes" : "")}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={busy || currentIndex <= 0} onClick={() => navigate(visible[currentIndex - 1])}>Previous Student</button>
          <button type="button" className={button} disabled={busy || currentIndex < 0 || currentIndex >= visible.length - 1} onClick={() => navigate(visible[currentIndex + 1])}>Next Student</button>
          {active.editable && <>
            <button type="button" className={button} disabled={busy} onClick={() => void save("draft")}>Save Draft</button>
            <button className={primary} disabled={busy}>{active.status === "SUBMITTED" ? "Resubmit" : "Submit"}</button>
            <button type="button" className={primary} disabled={busy} onClick={() => void save("submit", true)}>Submit &amp; Next Student</button>
            {["DRAFT", "SUBMITTED"].includes(active.status) && <button type="button" className={button} disabled={busy} onClick={() => void save("withdraw")}>Withdraw</button>}
          </>}
        </div>
      </form>
    </section>}
  </div>;
}
