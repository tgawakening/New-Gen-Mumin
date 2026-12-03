import { getCurrentSession } from "@/lib/auth/session";
import { teacherQuizResults } from "@/lib/quizzes/teacher-results";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const session = await getCurrentSession();
  if (!session || session.user.role !== "TEACHER")
    return Response.json(
      { error: "Teacher sign-in required." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  const result = await teacherQuizResults(
    session.user.id,
    (await params).sessionId,
  );
  return Response.json(result || { error: "Results not found." }, {
    status: result ? 200 : 404,
    headers: { "Cache-Control": "private, no-store" },
  });
}
