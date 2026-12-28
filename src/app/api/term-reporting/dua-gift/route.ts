import { getCurrentSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { facultyReviewAccess } from "@/lib/student-reports/faculty-review";
import { DUA_GIFT_FILENAME, isDuaGiftTerm } from "@/lib/student-reports/dua-gift";
import { originalDuaGiftPdf } from "@/lib/student-reports/dua-gift-pdf";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Content-Security-Policy": "frame-ancestors 'self'",
};
export async function GET(request: Request) {
  const session = await getCurrentSession();
  const params = new URL(request.url).searchParams;
  const campaign = params.get("campaign");
  if (session?.user.status !== "ACTIVE" || !campaign ||
      !(session.user.role === "ADMIN" || (session.user.role === "TEACHER" &&
        await facultyReviewAccess(session.user.id, campaign)))) {
    return new Response("Report review access required.", { status: 403, headers });
  }
  const record = await db.termEvaluationCampaign.findUnique({
    where: { id: campaign }, select: { term: { select: { startDate: true, endDate: true } } },
  });
  if (!record || !isDuaGiftTerm(record.term)) {
    return new Response("Dua gift unavailable for this term.", { status: 404, headers });
  }
  return new Response(new Uint8Array(originalDuaGiftPdf()), {
    headers: { ...headers, "Content-Type": "application/pdf",
      "Content-Disposition": (params.get("download") === "1" ? "attachment" : "inline") + '; filename="' + DUA_GIFT_FILENAME + '"' },
  });
}
