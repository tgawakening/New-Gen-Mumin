import { hasScheduleEnded } from "@/lib/live-classes/schedule-lifecycle";
import { sharedJoinStudents } from "@/lib/live-classes/shared-join";
import { recordPortalClassJoin } from "@/lib/live-classes/portal-join";
import { after, NextRequest, NextResponse } from "next/server";

import { getCurrentSession } from "@/lib/auth/session";
import { db } from "@/lib/db";

type RouteContext = { params: Promise<{ scheduleId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const { scheduleId } = await context.params;
  // Link previews, email scanners and GET prefetches must never earn points.
  // The confirmation page lists only the signed-in family's eligible learners.
  return NextResponse.redirect(new URL("/join/" + encodeURIComponent(scheduleId), request.url), 303);
}
/** Shared links only record attendance after an authenticated, explicit join. */
export async function POST(request: NextRequest, context: RouteContext) {
  const { scheduleId } = await context.params;
  const destination = new URL("/join/" + encodeURIComponent(scheduleId), request.url);
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
  try { if (!origin || new URL(origin).host !== host?.split(",")[0].trim() || request.headers.get("sec-fetch-site") === "cross-site") throw new Error(); }
  catch { return NextResponse.json({ error: "Unauthorized request" }, { status: 403 }); }
  const session = await getCurrentSession();
  if (!session) return NextResponse.redirect(new URL("/auth/login?next=" + encodeURIComponent(destination.pathname), request.url), 303);
  try {
    const form = await request.formData();
    const studentId = form.get("student");
    const schedule = await db.classSchedule.findUnique({ where: { id: scheduleId }, select: { programId: true, meetingUrl: true, endsOn: true } });
    if (!schedule || typeof studentId !== "string") return NextResponse.json({ error: "Invalid class or learner" }, { status: 400 });
    const students = await sharedJoinStudents(scheduleId, schedule.programId, session.user);
    if (!students.some(student => student.id === studentId)) return NextResponse.json({ error: "This learner is not on your account and class roster." }, { status: 403 });
    if (!schedule.meetingUrl || hasScheduleEnded(schedule)) throw new Error("Class unavailable");
    const meeting = new URL(schedule.meetingUrl);
    if (!["https:", "http:"].includes(meeting.protocol)) throw new Error("Invalid meeting URL");
    // Admission is verified above. Optional tracking must not delay a live lesson.
    after(async () => {
      try { await recordPortalClassJoin(scheduleId, studentId, session.user.id); }
      catch (error) { console.error("[shared-class-join] Attendance tracking failed after authorised redirect; reconcile with provider attendance", error instanceof Error ? error.name : "Unknown error"); }
    });
    return NextResponse.redirect(meeting, 303);
  } catch (error) {
    console.error("[shared-class-join] Could not complete tracked join", error);
    destination.searchParams.set("error", "retry");
    return NextResponse.redirect(destination, 303);
  }
}
