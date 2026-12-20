export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { ActionToast } from "@/components/dashboard/ActionToast";
import { FormSubmitButton } from "@/components/dashboard/FormSubmitButton";
import { TeacherDashboardFrame, TeacherSection } from "@/components/dashboard/teacher/TeacherDashboardFrame";
import { getCurrentSession, getDashboardHome } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { learnerRosterName } from "@/lib/students/roster-name";
import { getTeacherDashboardData } from "@/lib/teacher/dashboard";
import { getTeacherNavItems } from "@/lib/teacher/nav";
import {
  getLiveClassAudienceLabel,
  getScheduleRosterCandidates,
  getScheduleRosterStudentIds,
  getTeacherProgramRosterStudentIds,
  syncScheduleRoster,
} from "@/lib/live-classes/service";

type PageProps = {
  params: Promise<{ scheduleId: string }>;
  searchParams?: Promise<{ notice?: string; tone?: string }>;
};

function noticeHref(scheduleId: string, message: string, tone: "success" | "error" = "success") {
  const params = new URLSearchParams({ notice: message, tone });
  return `/teacher/live-sessions/${scheduleId}/roster?${params.toString()}`;
}

export default async function TeacherScheduleRosterPage({ params, searchParams }: PageProps) {
  const resolvedParams = await params;
  const session = await getCurrentSession();
  if (!session) redirect("/auth/login");
  if (session.user.role !== "TEACHER") redirect(getDashboardHome(session.user.role));

  const dashboard = await getTeacherDashboardData(session.user.id);
  if (!dashboard) redirect("/teacher-registration");

  const schedule = await db.classSchedule.findUnique({
    where: { id: resolvedParams.scheduleId },
    include: {
      teacher: {
        include: { user: true },
      },
      program: true,
    },
  });

  if (!schedule || schedule.teacher.userId !== session.user.id) {
    redirect("/teacher/live-sessions");
  }

  const candidates = await getScheduleRosterCandidates(schedule.programId, schedule.title);
  const scheduleRosterIds = new Set(await getScheduleRosterStudentIds(schedule.id));
  const defaultProgramRosterIds = await getTeacherProgramRosterStudentIds(schedule.teacherId, schedule.programId);
  const selectedIds = scheduleRosterIds.size ? scheduleRosterIds : new Set(defaultProgramRosterIds);

  async function saveScheduleRosterAction(formData: FormData) {
    "use server";

    const currentSession = await getCurrentSession();
    if (!currentSession || currentSession.user.role !== "TEACHER") redirect("/auth/login");

    const scheduleId = String(formData.get("scheduleId") || "");
    if (!scheduleId) {
      redirect("/teacher/live-sessions");
    }

    const scheduleItem = await db.classSchedule.findUnique({
      where: { id: scheduleId },
      include: { teacher: true },
    });
    if (!scheduleItem || scheduleItem.teacher.userId !== currentSession.user.id) {
      redirect("/teacher/live-sessions");
    }

    const selected = formData.getAll("studentIds").filter((value): value is string => typeof value === "string");

    const eligibleStudents = await getScheduleRosterCandidates(scheduleItem.programId, scheduleItem.title);
    const validStudentIds = new Set(
      eligibleStudents.map((student) => student.id),
    );
    const studentIds = selected.filter((id) => validStudentIds.has(id));

    try {
      await syncScheduleRoster(scheduleItem.id, studentIds);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to save session roster.";
      redirect(noticeHref(scheduleItem.id, message, "error"));
    }

    revalidatePath(`/teacher/live-sessions/${scheduleItem.id}/roster`);
    redirect(noticeHref(scheduleItem.id, "Session roster saved successfully.", "success"));
  }

  const paramsObj = searchParams ? await searchParams : {};

  return (
    <TeacherDashboardFrame
      title="Session Roster"
      subtitle={`Adjust student notifications and attendance roster for ${schedule.title}`}
      navItems={getTeacherNavItems()}
    >
      <ActionToast message={paramsObj.notice} tone={paramsObj.tone} />

      <TeacherSection eyebrow="Session roster" title="Choose students for this live session">
        <p className="text-sm leading-6 text-[#617184]">
          All students eligible for this programme are listed, as on the default roster. Students outside the session country group are shown with an explanation. Use this page to override the default programme roster for this specific session. If no overrides are saved, the default programme roster will be used.
        </p>
        <form action={saveScheduleRosterAction} className="mt-6 rounded-3xl border border-[#e5e9ef] bg-[#fbfcff] p-6">
          <input type="hidden" name="scheduleId" value={schedule.id} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-[#22304a]">{schedule.program.title}</h3>
              <p className="mt-1 text-sm text-[#5f6b7a]">Session on {schedule.weekday}, {schedule.startTime}-{schedule.endTime} {schedule.timezone}</p>
            </div>
            <FormSubmitButton className="rounded-full bg-[#0f4d81] px-5 py-3 text-sm font-semibold text-white" pendingLabel="Saving roster...">
              Save session roster
            </FormSubmitButton>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {candidates.map((student) => {
              const studentName = learnerRosterName(student);
              return (
                <label key={student.id} className="flex cursor-pointer flex-col rounded-2xl border border-[#dce4ed] bg-white p-4 text-sm text-[#22304a] transition hover:border-[#9eb2c8]">
                  <span className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      name="studentIds"
                      value={student.id}
                      defaultChecked={selectedIds.has(student.id)}
                      className="h-4 w-4 rounded border-[#cdd9e4] text-[#0f4d81]"
                    />
                    <span className="font-semibold">{studentName}</span>
                  </span>
                  <span className="mt-2 text-xs text-[#5f6b7a]">{student.user.email}</span>
                  {!student.matchesAudience ? (
                    <span className="mt-2 text-xs text-[#8a6327]">Outside the default audience ({getLiveClassAudienceLabel(schedule.title)}). Selecting this learner explicitly includes them in this class.</span>
                  ) : null}
                </label>
              );
            })}
          </div>
        </form>
      </TeacherSection>

      <TeacherSection eyebrow="Quick links" title="Other live session tools">
        <div className="space-y-3 text-sm text-[#5f6b7a]">
          <p>Changed your default roster? Save it on the Roster page so future sessions use the right student group.</p>
          <p>You can leave all checkboxes empty to revert to the default programme roster if one exists.</p>
        </div>
      </TeacherSection>

      <div className="mt-4">
        <Link href="/teacher/live-sessions" className="text-sm font-semibold text-[#0f4d81] underline">
          Back to live sessions
        </Link>
      </div>
    </TeacherDashboardFrame>
  );
}
