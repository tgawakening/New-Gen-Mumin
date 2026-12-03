import { quizResultsSummary } from "@/lib/quizzes/results";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentSession, getDashboardHome } from "@/lib/auth/session";
import { recentTeacherQuizResults } from "@/lib/quizzes/teacher-results";
import { TeacherQuizResultCards } from "@/components/quizzes/TeacherQuizResults";
export default async function TeacherResultsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const session = await getCurrentSession();
  if (!session) redirect("/auth/login");
  if (session.user.role !== "TEACHER")
    redirect(getDashboardHome(session.user.role));
  const { date } = await searchParams;
  let results: Awaited<ReturnType<typeof recentTeacherQuizResults>> = [],
    error = "";
  try {
    results = await recentTeacherQuizResults(session.user.id, {
      date,
      take: date ? 100 : 30,
    });
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes("homework date"))
      error = "Choose a valid date.";
    else throw cause;
  }
  return (
    <main className="min-h-screen bg-[#f7f4eb] px-4 py-8 text-[#22304a]">
      <section className="mx-auto max-w-6xl space-y-5">
        <Link href="/teacher/quizzes" className="inline-block py-2 underline">
          Back to quizzes
        </Link>
        <h1 className="text-2xl font-semibold">Quiz results by session</h1>
        <form className="flex flex-wrap items-end gap-3">
          <label className="grid gap-2 text-sm font-semibold">
            Quiz date (Pakistan time)
            <input
              type="date"
              name="date"
              defaultValue={date}
              className="min-h-11 rounded-xl border bg-white px-3"
            />
          </label>
          <button className="min-h-11 rounded-full bg-[#22304a] px-5 text-white">
            Show results
          </button>
          <Link href="/teacher/quizzes/results" className="py-3 underline">
            Clear date
          </Link>
        </form>
        {error && <p role="alert">{error}</p>}
        <p className="text-sm">
          {date
            ? "Latest 100 sessions on this date."
            : "Latest 30 sessions. Choose a date to find older quizzes."}{" "}
          Only sessions you taught are shown.
        </p>
        <TeacherQuizResultCards results={results.map(quizResultsSummary)} />
      </section>
    </main>
  );
}
