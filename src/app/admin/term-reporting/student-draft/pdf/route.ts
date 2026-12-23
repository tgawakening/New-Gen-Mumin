import { getCurrentSession } from "@/lib/auth/session";
import { buildStudentDraft, loadReportWorkspace } from "@/lib/student-reports/live-data";
import { createStudentReportPdf } from "@/lib/student-reports/pdf";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store, max-age=0" };
export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session || session.user.role !== "ADMIN" || session.user.status !== "ACTIVE") return new Response("Administrator sign-in required.", { status: 403, headers: noStore });
  const params = new URL(request.url).searchParams;
  const campaign = params.get("campaign"), student = params.get("student");
  if (!campaign || !student) return new Response("Missing report parameters.", { status: 400, headers: noStore });
  try {
    const workspace = await loadReportWorkspace(campaign);
    const draft = workspace ? await buildStudentDraft(workspace, student, params.getAll("quiz").slice(0,100),params.get("arabicLevel") ?? undefined) : null;
    if (!draft) return new Response("Draft not available.", { status: 404, headers: noStore });
    return new Response(createStudentReportPdf(draft), { headers: { ...noStore, "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="GenM_Private_Report_Draft.pdf"', "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN", "Content-Security-Policy": "frame-ancestors 'self'" } });
  } catch {
    // Never log private report data, remarks or identities.
    return new Response("Private draft rendering failed. Review the source records.", { status: 500, headers: noStore });
  }
}
