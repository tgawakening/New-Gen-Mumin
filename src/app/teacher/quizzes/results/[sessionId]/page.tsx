import { quizResultDate } from "@/lib/quizzes/results";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentSession, getDashboardHome } from "@/lib/auth/session";
import { teacherQuizResults } from "@/lib/quizzes/teacher-results";
import { QuizResultsTable } from "@/components/quizzes/TeacherQuizResults";
export default async function QuizResultsPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const session = await getCurrentSession();
  if (!session) redirect("/auth/login");
  if (session.user.role !== "TEACHER")
    redirect(getDashboardHome(session.user.role));
  const result = await teacherQuizResults(
    session.user.id,
    (await params).sessionId,
  );
  if (!result) notFound();
  return (
    <main className="min-h-screen bg-[#f7f4eb] px-3 py-8 text-[#22304a] sm:px-6">
      <article className="mx-auto max-w-6xl space-y-5 rounded-3xl bg-white p-4 sm:p-6">
        <Link
          href="/teacher/quizzes/results"
          className="inline-block py-2 underline"
        >
          Back to quiz results
        </Link>
        <h1 className="text-2xl font-semibold">{result.title}</h1>
        <p>
          {result.programme} · {quizResultDate(result.date)} · Pakistan time
        </p>
        <QuizResultsTable result={result} />
      </article>
    </main>
  );
}
