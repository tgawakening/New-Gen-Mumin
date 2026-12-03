import { quizResultsSummary } from "@/lib/quizzes/results";
import Link from "next/link";
import { recentTeacherQuizResults } from "@/lib/quizzes/teacher-results";
import { TeacherQuizResultCards } from "./TeacherQuizResults";
export async function TeacherQuizResultsOverview({
  teacherUserId,
}: {
  teacherUserId: string;
}) {
  const results = await recentTeacherQuizResults(teacherUserId);
  return (
    <section className="my-6 rounded-3xl bg-[#fbf6ef] p-4 text-[#22304a] sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Recent quiz results</h2>
        <Link
          href="/teacher/quizzes/results"
          className="py-2 text-sm font-semibold underline"
        >
          All results / choose date
        </Link>
      </div>
      <TeacherQuizResultCards results={results.map(quizResultsSummary)} />
    </section>
  );
}
