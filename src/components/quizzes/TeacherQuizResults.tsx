"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { quizResultDate, type QuizResults } from "@/lib/quizzes/results";

export function QuizResultsTable({ result }: { result: QuizResults }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        {result.rows.filter((row) => row.participated).length} participants ·{" "}
        {result.questions} questions · Highest scores first. Equal scores share
        a rank.
        {result.status !== "ENDED" &&
          " This quiz is still in progress; results are provisional."}
      </p>
      {result.historicalQuestions && (
        <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">
          This quiz has changed since it ran. Saved marks are preserved, but a
          reliable original maximum and unanswered count are unavailable.
        </p>
      )}
      <p className="text-xs text-slate-600 sm:hidden">
        Swipe across the table for answer counts and review. Student names stay
        visible.
      </p>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[650px] text-left text-sm">
          <caption className="sr-only">
            {result.title} student results for {quizResultDate(result.date)}{" "}
            Pakistan time
          </caption>
          <thead className="bg-slate-100">
            <tr>
              {[
                "Rank",
                "Student",
                "Score",
                "Correct",
                "Wrong",
                "Unanswered",
                "Review",
              ].map((label) => (
                <th
                  key={label}
                  scope="col"
                  className={`p-3 ${label === "Student" ? "sticky left-0 z-20 bg-slate-100" : ""}`}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={row.id} className="border-t border-slate-200 align-top">
                <td className="p-3">{row.rank ?? "—"}</td>
                <th
                  scope="row"
                  className="sticky left-0 z-10 min-w-36 max-w-44 break-words bg-white p-3 font-semibold"
                >
                  {row.name}
                  {!row.participated && (
                    <span className="block text-xs font-normal text-slate-500">
                      Not joined
                    </span>
                  )}
                </th>
                <td className="p-3 font-semibold">
                  {row.participated ? (
                    <>
                      {row.score}
                      {!result.historicalQuestions && <> / {result.maxScore}</>}
                      {!result.historicalQuestions && result.maxScore > 0 && (
                        <span className="block text-xs font-normal">
                          {Math.round((row.score / result.maxScore) * 100)}%
                        </span>
                      )}
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="p-3 text-emerald-800">
                  {row.participated ? row.correct : "—"}
                </td>
                <td className="p-3 text-red-800">
                  {row.participated ? row.wrong : "—"}
                </td>
                <td className="p-3">
                  {row.participated && !result.historicalQuestions
                    ? row.unanswered
                    : "—"}
                </td>
                <td className="p-3">
                  {row.pending > 0 && (
                    <p className="mb-2 text-amber-900">
                      {row.pending} awaiting review
                    </p>
                  )}
                  {row.answers.length > 0 && (
                    <details>
                      <summary className="cursor-pointer py-1 font-semibold underline">
                        Answers
                      </summary>
                      <ol className="mt-2 min-w-48 space-y-3">
                        {row.answers.map((answer) => (
                          <li key={answer.questionId}>
                            <p className="font-semibold">{answer.prompt}</p>
                            <p className="whitespace-pre-wrap break-words">
                              {answer.answer}
                            </p>
                            <p>
                              {answer.result} · {answer.points} points
                            </p>
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!result.rows.length && (
        <p>No saved participants or answers for this session.</p>
      )}
      <p className="text-xs text-slate-500">
        Scores and correct/wrong marks use the saved responses. Unanswered
        questions are separate from wrong answers. Maximum points refer to the
        currently saved quiz questions.
      </p>
    </div>
  );
}
type Summary = Omit<QuizResults, "rows"> & {
  rows: Omit<QuizResults["rows"][number], "answers">[];
};
export function TeacherQuizResultCards({ results }: { results: Summary[] }) {
  const dialog = useRef<HTMLDialogElement>(null),
    opener = useRef<HTMLButtonElement | null>(null),
    request = useRef<AbortController | null>(null);
  const [result, setResult] = useState<QuizResults | null>(null),
    [error, setError] = useState("");
  async function open(id: string, button: HTMLButtonElement) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    opener.current = button;
    setResult(null);
    setError("");
    dialog.current?.showModal();
    try {
      const response = await fetch(
        `/api/quizzes/results/${encodeURIComponent(id)}`,
        { signal: controller.signal, cache: "no-store" },
      );
      if (!response.ok)
        throw Error(
          "Could not load these results. Try again or open the full results page.",
        );
      const data = await response.json();
      if (!controller.signal.aborted) setResult(data);
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error ? cause.message : "Unable to load results.",
        );
    }
  }
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {results.map((item) => (
          <article
            key={item.id}
            className="min-w-0 rounded-2xl border border-[#eadfce] bg-white p-4"
          >
            <p className="text-xs text-slate-600">
              {quizResultDate(item.date)} · PKT
            </p>
            <h3 className="mt-2 text-lg font-semibold">{item.title}</h3>
            <p className="text-sm text-slate-600">
              {item.programme} ·{" "}
              {item.status === "ENDED" ? "Completed" : "In progress"}
            </p>
            <ol className="my-3 space-y-1 text-sm">
              {item.rows
                .filter((row) => row.participated)
                .slice(0, 3)
                .map((row) => (
                  <li key={row.id} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words">
                      {row.rank}. {row.name}
                    </span>
                    <strong className="shrink-0">{row.score} points</strong>
                  </li>
                ))}
            </ol>
            <p className="mb-3 text-xs text-slate-600">
              {item.rows.filter((row) => row.participated).length} participants
              · {item.questions} questions
            </p>
            <button
              type="button"
              className="min-h-11 rounded-full bg-[#22304a] px-4 py-2 text-sm font-semibold text-white"
              onClick={(event) => void open(item.id, event.currentTarget)}
            >
              View all results
            </button>
            <Link
              href={`/teacher/quizzes/results/${encodeURIComponent(item.id)}`}
              className="ml-3 inline-block py-3 text-sm underline"
            >
              Full page
            </Link>
          </article>
        ))}
      </div>
      {!results.length && (
        <p className="rounded-xl bg-white p-4 text-sm">
          No live quiz results yet. Sessions you teach will appear here after
          they start.
        </p>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="quiz-results-title"
        onClose={() => {
          request.current?.abort();
          opener.current?.focus();
        }}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          if (
            event.target === event.currentTarget &&
            (event.clientX < box.left ||
              event.clientX > box.right ||
              event.clientY < box.top ||
              event.clientY > box.bottom)
          )
            dialog.current?.close();
        }}
        className="m-auto max-h-[90dvh] w-[calc(100%_-_1.5rem)] max-w-5xl overflow-y-auto rounded-3xl border-0 bg-white p-4 text-[#22304a] shadow-2xl backdrop:bg-[#12213a]/70 sm:p-6"
      >
        <header className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h2 id="quiz-results-title" className="text-xl font-semibold">
              {result?.title || "Quiz results"}
            </h2>
            {result && (
              <p className="mt-1 text-sm">
                {quizResultDate(result.date)} · Pakistan time
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className="min-h-11 rounded-full border px-4 font-semibold"
          >
            Close
          </button>
        </header>
        {error ? (
          <p role="alert">{error}</p>
        ) : result ? (
          <>
            <QuizResultsTable result={result} />
            <Link
              href={`/teacher/quizzes/results/${encodeURIComponent(result.id)}`}
              className="mt-4 inline-block py-2 underline"
            >
              Open full results page
            </Link>
          </>
        ) : (
          <p role="status">Loading student results…</p>
        )}
      </dialog>
    </>
  );
}
