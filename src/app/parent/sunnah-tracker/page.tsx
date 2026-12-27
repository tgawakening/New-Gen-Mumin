import { isTrackerHolidayDate, TRACKER_HOLIDAY_MESSAGE, TrackerHolidayError } from "@/lib/community/tracker-holiday";
import { revalidatePath } from "next/cache";
import { SunnahAlreadySubmittedError } from "@/lib/community/quest";
import { redirect } from "next/navigation";

import { ActionToast } from "@/components/dashboard/ActionToast";
import { SunnahMotivationBanner } from "@/components/community/SunnahMotivationBanner";
import { SunnahTaskChecklistItem } from "@/components/community/SunnahTaskChecklistItem";
import {
  ChildSelector,
  FamilyDashboardFrame,
  MetricGrid,
  SectionCard,
  formatDate,
} from "@/components/dashboard/family/FamilyDashboardFrame";
import { getCurrentSession, getDashboardHome } from "@/lib/auth/session";
import {
  getStudentQuestData,
  isSunnahTrackerMission,
  parseSunnahTrackerDescription,
  submitMissionAttempt,
} from "@/lib/community/quest";
import { getParentDashboardData } from "@/lib/dashboard/family";
import { getParentNavItems } from "@/lib/dashboard/family-nav";
import { db } from "@/lib/db";
import { pointDayKey } from "@/lib/community/point-awards";
import { SunnahSubmitButton } from "@/components/dashboard/family/SunnahSubmitButton";

type PageProps = {
  searchParams?: Promise<{ child?: string; submitted?: string; already?: string; points?: string }>;
};

export default async function ParentSunnahTrackerPage({ searchParams }: PageProps) {
  const session = await getCurrentSession();
  if (!session) redirect("/auth/login");
  if (session.user.role !== "PARENT") redirect(getDashboardHome(session.user.role));

  const dashboard = await getParentDashboardData(session.user.id);
  if (!dashboard) redirect("/registration");
  if (!dashboard.children.length) {
    if (dashboard.pendingRegistrationId) redirect(`/registration/pending/${dashboard.pendingRegistrationId}`);
    redirect("/registration");
  }

  const params = searchParams ? await searchParams : {};
  const selectedChild = dashboard.children.find((child) => child.id === params.child) ?? dashboard.children[0];
  const programIds = selectedChild.courses.flatMap((course) => course.programIds.length ? course.programIds : [course.programId]);
  const quest = await getStudentQuestData(selectedChild.id, programIds, { includeCommunity: false });
  const trackers = quest.missions.filter(isSunnahTrackerMission);
  const holidayPaused = isTrackerHolidayDate(pointDayKey());
  const submittedToday = trackers.some((mission) => mission.attempts.some((attempt) => attempt.submissionDay === pointDayKey()));

  async function submitSunnahTracker(formData: FormData) {
    "use server";

    const currentSession = await getCurrentSession();
    if (!currentSession || currentSession.user.role !== "PARENT") redirect("/auth/login");
    const parent = await db.parentProfile.findUnique({ where: { userId: currentSession.user.id } });
    if (!parent) redirect("/registration");

    const childId = String(formData.get("childId") || "");
    const parentChild = await db.parentStudent.findUnique({
      where: { parentId_studentId: { parentId: parent.id, studentId: childId } },
      include: { student: { include: { user: true } } },
    });
    if (!parentChild) throw new Error("This learner is not linked to your parent dashboard.");

    const missionId = String(formData.get("missionId") || "");
    let awardedPoints = 0;
    try {
      const result = await submitMissionAttempt({
        missionId,
        studentId: childId,
        studentName: parentChild.student.displayName || (parentChild.student.user.firstName + " " + (parentChild.student.user.lastName || "")).trim(),
        formData,
      });
      awardedPoints = result.pointsAwarded;
    } catch (error) {
      if (error instanceof TrackerHolidayError) redirect("/parent/sunnah-tracker?child=" + childId);
      if (error instanceof SunnahAlreadySubmittedError) redirect("/parent/sunnah-tracker?child=" + childId + "&already=1");
      throw error;
    }

    revalidatePath("/parent/sunnah-tracker");
    revalidatePath("/student/missions");
    revalidatePath("/student");
    redirect(`/parent/sunnah-tracker?child=${childId}&submitted=1&points=${awardedPoints}`);
  }

  return (
    <FamilyDashboardFrame
      roleLabel="Parent Dashboard"
      title="Sunnah Tracker"
      subtitle="Submit daily Sunnah tasks in a clear checklist instead of WhatsApp messages."
      navItems={getParentNavItems(selectedChild.id)}
      pendingReason={dashboard.pendingReason}
    >
      <ActionToast message={params.submitted ? `Sunnah tracker submitted. ${params.points ?? "0"} house points awarded for today's submission and completed tasks.` : params.already ? "This learner has already submitted a Sunnah tracker today. No extra points were awarded." : undefined} tone={params.already ? "error" : "success"} />

      {holidayPaused && <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-[#22304a]"><p className="font-bold text-base">Holiday break</p><p>{TRACKER_HOLIDAY_MESSAGE}</p></div>}

      <SectionCard eyebrow="Child selector" title="Choose a learner">
        <ChildSelector
          learners={dashboard.children.map((child) => ({ id: child.id, name: child.name }))}
          selectedChildId={selectedChild.id}
          basePath="/parent/sunnah-tracker"
        />
      </SectionCard>

      <MetricGrid
        metrics={[
          { label: "Qabila", value: quest.membership.qabilaGroup ?? "Assignment pending", hint: "Your supervised community team." },
          { label: "Student points", value: String(quest.studentTotal), hint: "Total earned points." },
          { label: "Qabila points", value: String(quest.houseTotal), hint: "Shared verified contribution." },
          { label: "Trackers", value: String(trackers.length), hint: "Available Sunnah templates." },
        ]}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_320px]">
        <SectionCard eyebrow="Daily checklist" title={`${selectedChild.name}'s Sunnah tasks`} icon="check">
          <div className="space-y-4">
            {trackers.map((mission) => {
              const latestAttempt = mission.attempts[0] ?? null;
              const details = parseSunnahTrackerDescription(mission.description);
              return (
                <div key={mission.id} className="rounded-[24px] bg-[#fbf6ef] p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-semibold text-[#22304a]">{mission.title}</h3>
                      <p className="mt-2 text-sm leading-6 text-[#5f6b7a]">
                        {details?.description ?? "Tick each Sunnah task completed today."}
                      </p>
                    </div>
                    <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#22304a]">
                      {mission.questions.length} tasks
                    </span>
                  </div>

                  <div className="mt-4"><SunnahMotivationBanner text={details?.motivationText} source={details?.motivationSource} /></div>

                  {latestAttempt ? (
                    <p className="mt-3 rounded-2xl bg-white px-4 py-3 text-sm text-[#4d5a6b]">
                      Latest submission: {latestAttempt.pointsAwarded} points - {formatDate(latestAttempt.submittedAt)}
                    </p>
                  ) : null}

                  {!holidayPaused && <form action={submitSunnahTracker} encType="multipart/form-data" className="mt-4 space-y-3 rounded-[18px] bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                    <input type="hidden" name="childId" value={selectedChild.id} />
                    <input type="hidden" name="missionId" value={mission.id} />
                    <div className="grid gap-3 sm:grid-cols-2">
                      {mission.questions.map((question) => <SunnahTaskChecklistItem key={question.id} question={question} />)}
                    </div>
                    <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                      Optional note
                      <textarea name="reflection" rows={3} className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" placeholder="Any note for today's tracker?" />
                    </label>
                    <label className="grid gap-2 rounded-2xl border border-dashed border-[#c8d3df] bg-[#f7fafc] p-4 text-sm font-semibold text-[#22304a]">
                      Sunnah task images (optional, up to 5)
                      <input name="evidenceImages" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple className="text-sm font-normal file:mr-3 file:rounded-full file:border-0 file:bg-[#22304a] file:px-4 file:py-2 file:font-semibold file:text-white" />
                      <span className="text-xs font-normal text-[#617184]">Upload clear photos requested by the teacher. Maximum 8 MB per image.</span>
                    </label>
                    <SunnahSubmitButton disabled={selectedChild.accessLocked} submittedToday={submittedToday} />
                  </form>}
                </div>
              );
            })}
            {!holidayPaused && !trackers.length ? (
              <p className="rounded-2xl bg-[#fbf6ef] px-4 py-4 text-sm leading-7 text-[#6b7482]">
                Sunnah tracker templates will appear here after a teacher publishes them.
              </p>
            ) : null}
          </div>
        </SectionCard>

        <SectionCard eyebrow="Recent records" title="Points ledger" icon="trophy">
          <div className="space-y-3">
            {quest.pointLedger.filter((entry) => entry.sourceType.startsWith("SUNNAH")).slice(0, 8).map((entry) => (
              <div key={entry.id} className="rounded-2xl bg-[#fbf6ef] px-4 py-3 text-sm text-[#4d5a6b]">
                <p className="font-semibold text-[#22304a]">{entry.points} points</p>
                <p className="mt-1 leading-5">{entry.reason}</p>
                <p className="mt-1 text-xs text-[#6d7785]">{formatDate(entry.awardedAt)}</p>
              </div>
            ))}
            {!quest.pointLedger.some((entry) => entry.sourceType.startsWith("SUNNAH")) ? (
              <p className="rounded-2xl bg-[#fbf6ef] px-4 py-4 text-sm leading-7 text-[#6b7482]">
                Sunnah tracker submissions will appear here.
              </p>
            ) : null}
          </div>
        </SectionCard>
      </div>
    </FamilyDashboardFrame>
  );
}

