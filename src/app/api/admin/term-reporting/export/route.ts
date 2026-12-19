import { getCurrentSession } from "@/lib/auth/session";
import { adminEvaluationData } from "@/lib/term-evaluations/service";
import { evaluationCsv, filterEvaluations } from "@/lib/term-evaluations/reporting";

export async function GET(request: Request) {
  if ((await getCurrentSession())?.user.role !== "ADMIN") return new Response("Forbidden", { status: 403 });
  const params = new URL(request.url).searchParams;
  const report = await adminEvaluationData(params.get("campaign") ?? "");
  if (!report) return new Response("Campaign unavailable", { status: 404 });
  const filters = Object.fromEntries(["programme", "teacher", "class", "student", "status"].map(key => [key, params.get(key) ?? ""]));
  return new Response("\uFEFF" + evaluationCsv(filterEvaluations(report.rows, filters), report.campaign.term.title), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="term-end-evaluations.csv"',
      "Cache-Control": "private, no-store",
    },
  });
}
