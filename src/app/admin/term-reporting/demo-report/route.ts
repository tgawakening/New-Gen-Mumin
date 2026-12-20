import { getCurrentSession } from "@/lib/auth/session";
import { demoStudentReport } from "@/lib/student-reports/demo";
import { createStudentReportPdf } from "@/lib/student-reports/pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session || session.user.role !== "ADMIN" || session.user.status !== "ACTIVE") {
    return new Response("Administrator sign-in required.", { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  // Never accept report data, a learner ID, a term ID, or file paths from the
  // request. Only the isolated fictional demo is enabled in this phase.
  const params = new URL(request.url).searchParams;
  const download = params.get("download") === "1";
  const autoPrint = !download && params.get("print") === "1";
  try {
    const bytes = createStudentReportPdf(demoStudentReport, autoPrint);
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="GenM_Six_Month_Student_Report_Demo.pdf"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "SAMEORIGIN",
        "Content-Security-Policy": "frame-ancestors 'self'",
      },
    });
  } catch (error) {
    console.error("Demo student report rendering failed", error);
    return new Response("The report preview could not be generated. Please reload or try again.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
