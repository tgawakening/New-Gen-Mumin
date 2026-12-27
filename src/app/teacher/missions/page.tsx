import { isTrackerHolidayDate } from "@/lib/community/tracker-holiday";
import { trackerMonthWindow } from "@/lib/community/tracker-month";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { MissionKind, MissionQuestionType, MissionStatus } from "@prisma/client";

import { ActionToast } from "@/components/dashboard/ActionToast";
import { SunnahTrackerTaskBuilder } from "@/components/community/SunnahTrackerTaskBuilder";
import { DEFAULT_SUNNAH_MOTIVATION, DEFAULT_SUNNAH_SOURCE } from "@/components/community/SunnahMotivationBanner";
import {
  TeacherDashboardFrame,
  TeacherMetricGrid,
  TeacherSection,
  formatDate,
} from "@/components/dashboard/teacher/TeacherDashboardFrame";
import { getCurrentSession, getDashboardHome } from "@/lib/auth/session";
import { pointDayKey } from "@/lib/community/point-awards";
import { buildSunnahTrackerDescription, isSunnahTrackerMission, parseSunnahTrackerDescription } from "@/lib/community/quest";
import { db } from "@/lib/db";
import { getTeacherDashboardData } from "@/lib/teacher/dashboard";
import { getTeacherNavItems } from "@/lib/teacher/nav";
import { sendSunnahTrackerPublishedEmail } from "@/lib/email/notifications";
import { sunnahTaskIcon, sunnahTaskLabel, SUNNAH_TASK_ICONS } from "@/lib/community/sunnah-icons";

function userName(user: { firstName: string; lastName: string | null; email: string }) {
  return `${user.firstName} ${user.lastName ?? ""}`.trim() || user.email;
}

function answerValue(answer: unknown) {
  const value = typeof answer === "object" && answer !== null && "value" in answer ? (answer as { value?: unknown }).value : answer;
  return String(value ?? "");
}

type SunnahEvidence = { id: string; name: string; webViewLink: string | null; webContentLink: string | null; thumbnailLink: string | null };
function answerEvidence(answer: unknown): SunnahEvidence[] {
  if (!answer || typeof answer !== "object" || !("evidence" in answer)) return [];
  const evidence = (answer as { evidence?: unknown }).evidence;
  if (!Array.isArray(evidence)) return [];
  return evidence.filter((item): item is SunnahEvidence => Boolean(item && typeof item === "object" && "id" in item && "name" in item));
}
type PageProps = {
  searchParams?: Promise<{ created?: string; updated?: string; deleted?: string; reviewed?: string; submission?: string }>;
};

export default async function TeacherMissionsPage({ searchParams }: PageProps) {
  const session = await getCurrentSession();
  if (!session) redirect("/auth/login");
  if (session.user.role !== "TEACHER") redirect(getDashboardHome(session.user.role));

  const dashboard = await getTeacherDashboardData(session.user.id);
  if (!dashboard) redirect("/teacher-registration");

  const programIds = dashboard.rosters.map((roster) => roster.programId);
  const missions = await db.mission.findMany({
    where: { programId: { in: programIds.length ? programIds : ["__none__"] } },
    orderBy: { createdAt: "desc" },
    include: {
      program: true,
      questions: { orderBy: { sortOrder: "asc" } },
      attempts: true,
    },
  });
  const params = searchParams ? await searchParams : {};
  const rawSunnahAttempts = await db.missionAttempt.findMany({
    where: {
      submittedAt: { not: null },
      mission: { programId: { in: programIds.length ? programIds : ["__none__"] } },
    },
    orderBy: [{ submittedAt: "desc" }, { createdAt: "desc" }],
    take: 60,
    include: {
      mission: { include: { program: true, questions: { orderBy: { sortOrder: "asc" } } } },
      answers: { include: { question: true }, orderBy: { question: { sortOrder: "asc" } } },
      student: {
        include: {
          user: true,
          parents: { include: { parent: { include: { user: true } } } },
        },
      },
    },
  });
  const recentSunnahAttempts = rawSunnahAttempts.filter((attempt) => isSunnahTrackerMission(attempt.mission)).slice(0, 20);
  const reviewLedgers = recentSunnahAttempts.length
    ? await db.housePointLedger.findMany({
        where: { sourceType: "SUNNAH_REVIEW", sourceId: { in: recentSunnahAttempts.map((attempt) => attempt.id) } },
        orderBy: { awardedAt: "desc" },
      })
    : [];
  const reviewByAttempt = new Map(reviewLedgers.map((entry) => [entry.sourceId, entry]));


  async function getTeacherAssignedProgramIds(userId: string) {
    "use server";
    const teacher = await db.teacherProfile.findUnique({
      where: { userId },
      include: { programAssignments: true },
    });
    if (!teacher) redirect("/teacher-registration");
    return teacher.programAssignments.map((assignment) => assignment.programId);
  }

  async function createMission(formData: FormData) {
    "use server";

    const currentSession = await getCurrentSession();
    if (!currentSession || currentSession.user.role !== "TEACHER") redirect("/auth/login");
    const assignedProgramIds = await getTeacherAssignedProgramIds(currentSession.user.id);

    const programId = String(formData.get("programId") || "");
    if (!assignedProgramIds.includes(programId)) throw new Error("You can only create missions for assigned programs.");

    const title = String(formData.get("title") || "").trim();
    const prompt = String(formData.get("prompt") || "").trim();
    const answer = String(formData.get("answer") || "").trim();
    if (!title || !prompt) throw new Error("Mission title and question are required.");

    const choices = String(formData.get("choices") || "")
      .split(/\n|,/)
      .map((choice) => choice.trim())
      .filter(Boolean);
    const questionType = String(formData.get("questionType") || "MCQ") as keyof typeof MissionQuestionType;
    const basePoints = Math.max(5, Number(formData.get("basePoints") || 25));

    await db.mission.create({
      data: {
        programId,
        title,
        description: String(formData.get("description") || "").trim() || null,
        kind: String(formData.get("kind") || MissionKind.DAILY) as MissionKind,
        status: formData.get("isPublished") === "on" ? MissionStatus.PUBLISHED : MissionStatus.DRAFT,
        basePoints,
        questions: {
          create: {
            prompt,
            type: MissionQuestionType[questionType] ?? MissionQuestionType.MCQ,
            points: Math.max(1, Number(formData.get("points") || 5)),
            sortOrder: 1,
            answerKey: answer ? { answer } : undefined,
            meta: choices.length ? { choices } : undefined,
          },
        },
      },
    });

    revalidatePath("/teacher/missions");
    revalidatePath("/student/missions");
    redirect("/teacher/missions?created=1");
  }

  async function createSunnahTracker(formData: FormData) {
    "use server";

    const currentSession = await getCurrentSession();
    if (!currentSession || currentSession.user.role !== "TEACHER") redirect("/auth/login");
    const assignedProgramIds = await getTeacherAssignedProgramIds(currentSession.user.id);

    const programId = String(formData.get("programId") || "");
    if (!assignedProgramIds.includes(programId)) throw new Error("You can only create Sunnah trackers for assigned programs.");

    const title = String(formData.get("title") || "").trim() || "Daily Sunnah Tracker";
    const description = String(formData.get("description") || "").trim();
    const motivationText = String(formData.get("motivationText") || "").trim();
    const motivationSource = String(formData.get("motivationSource") || "").trim();
    const taskPrompts = formData.getAll("taskPrompt").map(String);
    const taskIcons = formData.getAll("taskIcon").map(String);
    const validIconKeys = new Set<string>(SUNNAH_TASK_ICONS.map((icon) => icon.key));
    const tasks = taskPrompts.map((prompt, index) => ({ prompt: prompt.trim(), iconKey: validIconKeys.has(taskIcons[index] as (typeof SUNNAH_TASK_ICONS)[number]["key"]) ? taskIcons[index] : SUNNAH_TASK_ICONS[0].key })).filter((task) => task.prompt);
    if (!tasks.length) throw new Error("Add at least one Sunnah task.");
    const taskPoints = 10;
    const basePoints = 5;
    const trackerMonth = String(formData.get("trackerMonth") || "");
    const { opensAt, closesAt } = trackerMonthWindow(trackerMonth);

    const isPublished = formData.get("isPublished") === "on";
    const tracker = await db.mission.create({
      data: {
        programId,
        title,
        description: buildSunnahTrackerDescription(description, motivationText, motivationSource),
        kind: MissionKind.DAILY,
        status: isPublished ? MissionStatus.PUBLISHED : MissionStatus.DRAFT,
        basePoints,
        opensAt,
        closesAt,
        questions: {
          create: tasks.map((task, index) => ({
            prompt: task.prompt,
            type: MissionQuestionType.TRUE_FALSE,
            points: taskPoints,
            sortOrder: index + 1,
            answerKey: { answer: "true" },
            meta: { sunnahTask: true, iconKey: task.iconKey },
          })),
        },
      },
    });

    if (isPublished && !isTrackerHolidayDate(pointDayKey())) {
      const enrollments = await db.enrollment.findMany({
        where: { programId, status: { in: ["ACTIVE", "CONFIRMED", "COMPLETED"] } },
        include: { student: { include: { user: true } }, parent: { include: { user: true } }, program: true },
      });
      const recipients = new Map<string, { userId: string; href: string; body: string }>();
      for (const enrollment of enrollments) {
        const studentName = enrollment.student.displayName || userName(enrollment.student.user);
        recipients.set(`${enrollment.student.userId}:${enrollment.studentId}`, { userId: enrollment.student.userId, href: "/student/missions?type=sunnah", body: `${title} is ready for ${studentName}. Submit once each day.` });
        recipients.set(`${enrollment.parent.userId}:${enrollment.studentId}`, { userId: enrollment.parent.userId, href: `/parent/sunnah-tracker?child=${enrollment.studentId}`, body: `${title} is ready for ${studentName}. Submit once each day.` });
      }
      if (recipients.size) await db.notification.createMany({ data: [...recipients.values()].map((recipient) => ({ ...recipient, title: "New Sunnah tracker available" })) });
      const emailRecipients = new Map<string, (typeof enrollments)[number]>();
      for (const enrollment of enrollments) emailRecipients.set(enrollment.parent.user.email.toLowerCase() + ":" + enrollment.studentId, enrollment);
      await Promise.allSettled([...emailRecipients.values()].map((enrollment) => sendSunnahTrackerPublishedEmail({
        toEmail: enrollment.parent.user.email,
        recipientName: userName(enrollment.parent.user),
        studentName: enrollment.student.displayName || userName(enrollment.student.user),
        programTitle: enrollment.program.title,
        trackerTitle: tracker.title,
        teacherName: userName(currentSession.user),
        trackerPath: `/parent/sunnah-tracker?child=${enrollment.studentId}`,
        motivationText,
        motivationSource,
      })));
    }
    revalidatePath("/teacher/missions");
    revalidatePath("/student/missions");
    revalidatePath("/parent/sunnah-tracker");
    redirect("/teacher/missions?created=1");
  }

  async function updateSunnahTracker(formData: FormData) {
    "use server";
    const currentSession = await getCurrentSession();
    if (!currentSession || currentSession.user.role !== "TEACHER") redirect("/auth/login");
    const assignedProgramIds = await getTeacherAssignedProgramIds(currentSession.user.id);
    const missionId = String(formData.get("missionId") || "");
    const mission = await db.mission.findUnique({ where: { id: missionId }, include: { questions: true } });
    if (!mission || !mission.programId || !assignedProgramIds.includes(mission.programId) || !isSunnahTrackerMission(mission)) {
      throw new Error("This Sunnah tracker is not available for editing.");
    }
    const taskIds = formData.getAll("taskId").map(String);
    const taskPrompts = formData.getAll("taskPrompt").map(String);
    const taskIcons = formData.getAll("taskIcon").map(String);
    const validIconKeys = new Set<string>(SUNNAH_TASK_ICONS.map((icon) => icon.key));
    const tasks = taskPrompts.map((prompt, index) => ({ id: taskIds[index] || "", prompt: prompt.trim(), iconKey: validIconKeys.has(taskIcons[index]) ? taskIcons[index] : SUNNAH_TASK_ICONS[0].key })).filter((task) => task.prompt);
    if (!tasks.length) throw new Error("Keep at least one Sunnah task.");
    const details = parseSunnahTrackerDescription(mission.description);
    await db.$transaction(async (tx) => {
      await tx.mission.update({
        where: { id: mission.id },
        data: {
          title: String(formData.get("title") || "").trim() || mission.title,
          description: buildSunnahTrackerDescription(
            String(formData.get("description") || details?.description || ""),
            String(formData.get("motivationText") || details?.motivationText || ""),
            String(formData.get("motivationSource") || details?.motivationSource || ""),
          ),
        },
      });
      const retainedIds = tasks.map((task) => task.id).filter(Boolean);
      await tx.missionQuestion.deleteMany({ where: { missionId: mission.id, id: { notIn: retainedIds.length ? retainedIds : ["__none__"] }, answers: { none: {} } } });
      for (const [index, task] of tasks.entries()) {
        const data = { prompt: task.prompt, sortOrder: index + 1, meta: { sunnahTask: true, iconKey: task.iconKey } };
        if (task.id && mission.questions.some((question) => question.id === task.id)) await tx.missionQuestion.update({ where: { id: task.id }, data });
        else await tx.missionQuestion.create({ data: { missionId: mission.id, type: MissionQuestionType.TRUE_FALSE, points: 10, answerKey: { answer: "true" }, ...data } });
      }
    });
    revalidatePath("/teacher/missions");
    revalidatePath("/student/missions");
    revalidatePath("/parent/sunnah-tracker");
    redirect("/teacher/missions?updated=1");
  }

  async function deleteMission(formData: FormData) {
    "use server";

    const currentSession = await getCurrentSession();
    if (!currentSession || currentSession.user.role !== "TEACHER") redirect("/auth/login");
    const assignedProgramIds = await getTeacherAssignedProgramIds(currentSession.user.id);

    const missionId = String(formData.get("missionId") || "");
    const mission = await db.mission.findUnique({ where: { id: missionId } });
    if (!mission || !mission.programId || !assignedProgramIds.includes(mission.programId)) {
      throw new Error("Mission is not available for this teacher.");
    }

    await db.mission.delete({ where: { id: mission.id } });
    revalidatePath("/teacher/missions");
    revalidatePath("/student/missions");
    revalidatePath("/parent/sunnah-tracker");
    redirect("/teacher/missions?deleted=1");
  }

  async function reviewSunnahSubmission(formData: FormData) {
    "use server";

    const currentSession = await getCurrentSession();
    if (!currentSession || currentSession.user.role !== "TEACHER") redirect("/auth/login");
    const assignedProgramIds = await getTeacherAssignedProgramIds(currentSession.user.id);

    const attemptId = String(formData.get("attemptId") || "");
    const feedback = String(formData.get("feedback") || "").trim();
    if (!feedback) throw new Error("Add a feedback message before sending.");

    const attempt = await db.missionAttempt.findUnique({
      where: { id: attemptId },
      include: {
        mission: true,
        student: {
          include: {
            user: true,
            parents: { include: { parent: { include: { user: true } } } },
          },
        },
      },
    });
    if (!attempt || !attempt.mission.programId || !assignedProgramIds.includes(attempt.mission.programId) || !isSunnahTrackerMission(attempt.mission)) {
      throw new Error("This Sunnah tracker submission is not available for this teacher.");
    }

    const notificationBody = feedback;
    const notifyUsers = Array.from(new Set([attempt.student.userId, ...attempt.student.parents.map((link) => link.parent.userId)]));
    await db.notification.createMany({
      data: notifyUsers.map((userId) => ({
        userId,
        title: "Sunnah tracker feedback",
        body: `${userName(attempt.student.user)} - ${notificationBody}`,
        href: "/student/missions?type=sunnah",
      })),
    });

    revalidatePath("/teacher/missions");
    revalidatePath("/student/missions");
    revalidatePath("/parent/sunnah-tracker");
    redirect("/teacher/missions?reviewed=1");
  }

  return (
    <TeacherDashboardFrame
      title="Missions & Sunnah"
      subtitle="Create daily missions, reflection challenges, and checkbox-based Sunnah trackers for house points."
      navItems={getTeacherNavItems()}
    >
      {isTrackerHolidayDate(pointDayKey()) && <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-[#22304a]">Sunnah tracking is paused through 4 January. Daily logging and new tracker announcements resume on 5 January. Existing submissions remain available for review.</div>}
      <ActionToast message={params.created ? "Mission created." : params.deleted ? "Mission deleted." : params.reviewed ? "Sunnah feedback sent." : undefined} />

      <TeacherMetricGrid
        metrics={[
          { label: "Activities", value: String(missions.length), hint: "Created for your programmes." },
          { label: "Sunnah trackers", value: String(missions.filter(isSunnahTrackerMission).length), hint: "Daily checklist templates." },
          { label: "Published", value: String(missions.filter((mission) => mission.status === "PUBLISHED").length), hint: "Visible to families." },
          { label: "Submissions", value: String(missions.reduce((sum, mission) => sum + mission.attempts.length, 0)), hint: "Student/parent records." },
          { label: "Sunnah reviews", value: String(recentSunnahAttempts.length), hint: "Recent checklist submissions." },
        ]}
      />

      <TeacherSection eyebrow="Review" title="Recent Sunnah tracker submissions">
        <div className="space-y-4">
          {recentSunnahAttempts.map((attempt) => {
            const existingReview = reviewByAttempt.get(attempt.id);
            const evidence = attempt.answers.flatMap((answer) => answerEvidence(answer.answer));
            return (
              <div key={attempt.id} id={attempt.id} className={`rounded-[22px] border p-4 text-sm ${params.submission === attempt.id ? "border-[#f0a85a] bg-[#fff7e8]" : "border-[#eadfce] bg-[#fbf6ef]"}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#b46a2c]">{attempt.mission.program?.title ?? "Programme"}</p>
                    <h3 className="mt-1 text-lg font-semibold text-[#22304a]">{attempt.mission.title}</h3>
                    <p className="mt-1 text-[#5f6b7a]">
                      {userName(attempt.student.user)} submitted on {formatDate(attempt.submittedAt ?? attempt.createdAt)}
                    </p>
                  </div>
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#22304a]">
                    {attempt.pointsAwarded} auto points
                  </span>
                </div>

                <div className="mt-4 grid gap-2 md:grid-cols-2">
                  {attempt.answers.map((answer) => {
                    const checked = answerValue(answer.answer).toLowerCase() === "true";
                    return (
                      <div key={answer.id} className="rounded-2xl bg-white px-4 py-3">
                        <p className="font-semibold text-[#22304a]">{checked ? "Completed" : "Not completed"}</p>
                        <p className="mt-1 leading-6 text-[#5f6b7a]">{answer.question.prompt}</p>
                      </div>
                    );
                  })}
                </div>

                {attempt.reflection ? (
                  <div className="mt-3 rounded-2xl bg-white px-4 py-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#b46a2c]">Parent/student note</p>
                    <p className="mt-1 leading-6 text-[#4d5a6b]">{attempt.reflection}</p>
                  </div>
                ) : null}

                {evidence.length ? (
                  <div className="mt-3 rounded-2xl bg-white p-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#b46a2c]">Uploaded Sunnah evidence ({evidence.length})</p>
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                      {evidence.map((image) => (
                        <a key={image.id} href={`/api/sunnah-evidence/${attempt.id}/${image.id}`} target="_blank" rel="noreferrer" className="group overflow-hidden rounded-2xl border border-[#e2e8ef] bg-[#f7fafc]">
                          {image.thumbnailLink || image.webContentLink ? <img src={`/api/sunnah-evidence/${attempt.id}/${image.id}`} alt={image.name} className="h-28 w-full object-cover transition group-hover:scale-105" /> : <div className="flex h-28 items-center justify-center px-3 text-center text-xs text-[#617184]">Open image</div>}
                          <p className="truncate px-3 py-2 text-xs font-semibold text-[#22304a]">{image.name}</p>
                        </a>
                      ))}
                    </div>
                  </div>
                ) : null}

                {existingReview ? (
                  <p className="mt-3 rounded-2xl bg-[#eef8f0] px-4 py-3 text-sm font-semibold text-[#2f6b4b]">
                    Reviewed - {existingReview.points} extra point(s) awarded on {formatDate(existingReview.awardedAt)}
                  </p>
                ) : null}

                <form action={reviewSunnahSubmission} className="mt-4 grid gap-3 rounded-2xl bg-white p-4 md:grid-cols-[minmax(0,1fr)_auto]">
                  <input type="hidden" name="attemptId" value={attempt.id} />
                  <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                    Message to student/parent
                    <input name="feedback" placeholder="Good effort, keep practicing this Sunnah daily." className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" />
                  </label>
                  <button className="self-end rounded-full bg-[#22304a] px-5 py-3 text-sm font-semibold text-white">Send feedback</button>
                </form>
              </div>
            );
          })}
          {!recentSunnahAttempts.length ? (
            <p className="rounded-2xl bg-[#fbf6ef] px-4 py-4 text-sm leading-7 text-[#6b7482]">
              Sunnah tracker submissions will appear here as soon as students submit them.
            </p>
          ) : null}
        </div>
      </TeacherSection>

      <div className="grid gap-6 2xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <TeacherSection eyebrow="Create" title="New mission">
          <form action={createMission} className="grid gap-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Programme
                <select name="programId" required className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm">
                  {dashboard.rosters.map((roster) => (
                    <option key={roster.programId} value={roster.programId}>{roster.title}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Mission type
                <select name="kind" defaultValue={MissionKind.DAILY} className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm">
                  <option value={MissionKind.DAILY}>Daily</option>
                  <option value={MissionKind.WEEKLY}>Weekly</option>
                  <option value={MissionKind.REFLECTION}>Reflection</option>
                  <option value={MissionKind.TEAM_BATTLE}>Team battle</option>
                </select>
              </label>
            </div>
            <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
              Title
              <input name="title" required className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" />
            </label>
            <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
              Description
              <textarea name="description" rows={2} className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" />
            </label>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_180px_140px]">
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Question
                <input name="prompt" required className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" />
              </label>
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Question type
                <select name="questionType" defaultValue="MCQ" className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm">
                  <option value="MCQ">MCQ</option>
                  <option value="TRUE_FALSE">True/false</option>
                  <option value="FILL_IN_BLANK">Fill blank</option>
                  <option value="SHORT_REFLECTION">Reflection</option>
                </select>
              </label>
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Points
                <input name="points" type="number" min="1" defaultValue="5" className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" />
              </label>
            </div>
            <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
              Choices
              <textarea name="choices" rows={2} placeholder="Comma or line separated for MCQ" className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" />
            </label>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_160px_160px]">
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Correct answer
                <input name="answer" className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" />
              </label>
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Base points
                <input name="basePoints" type="number" min="5" defaultValue="25" className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" />
              </label>
              <label className="flex items-center gap-3 rounded-2xl border border-[#d8e3ed] bg-[#fbfdff] px-4 py-3 text-sm font-semibold text-[#22304a]">
                <input name="isPublished" type="checkbox" defaultChecked />
                Publish now
              </label>
            </div>
            <button className="w-fit rounded-full bg-[#22304a] px-5 py-3 text-sm font-semibold text-white">Create mission</button>
          </form>
        </TeacherSection>

        <TeacherSection eyebrow="Sunnah tracker" title="Daily checkbox template">
          <form action={createSunnahTracker} className="grid gap-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Programme
                <select name="programId" required className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm">
                  {dashboard.rosters.map((roster) => (
                    <option key={roster.programId} value={roster.programId}>{roster.title}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Tracker month
                <input name="trackerMonth" type="month" required defaultValue={pointDayKey().slice(0, 7)} className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" />
              </label>
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Tracker title
                <input name="title" defaultValue="Daily Sunnah Tracker" className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" />
              </label>
            </div>
            <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
              Short note for parents
              <textarea name="description" rows={2} placeholder="Tick the tasks completed today. Add a note if needed." className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" />
            </label>
            <SunnahTrackerTaskBuilder />
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">Motivational Qur&apos;an verse or Hadith<textarea name="motivationText" rows={2} defaultValue={DEFAULT_SUNNAH_MOTIVATION} className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" /></label>
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">Source<input name="motivationSource" defaultValue={DEFAULT_SUNNAH_SOURCE} placeholder="Qur\'an 3:31 or Hadith source" className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" /></label>
            </div>
            <div className="grid gap-4 sm:grid-cols-[140px_140px_1fr]">
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Task points
                <input name="taskPoints" type="number" value="10" readOnly className="rounded-2xl border border-[#d8e3ed] bg-[#f4f7fa] px-4 py-3 text-sm" />
              </label>
              <label className="grid gap-2 text-sm font-semibold text-[#22304a]">
                Base points
                <input name="basePoints" type="number" value="5" readOnly className="rounded-2xl border border-[#d8e3ed] bg-[#f4f7fa] px-4 py-3 text-sm" />
              </label>
              <label className="flex items-center gap-3 rounded-2xl border border-[#d8e3ed] bg-[#fbfdff] px-4 py-3 text-sm font-semibold text-[#22304a]">
                <input name="isPublished" type="checkbox" defaultChecked />
                Publish for parents/students
              </label>
            </div>
            <button className="w-fit rounded-full bg-[#22304a] px-5 py-3 text-sm font-semibold text-white">Create Sunnah tracker</button>
          </form>
        </TeacherSection>

        <TeacherSection eyebrow="Library" title="Mission activity">
          <div className="space-y-4">
            {missions.map((mission) => {
              const sunnahTracker = isSunnahTrackerMission(mission);
              const sunnahDetails = parseSunnahTrackerDescription(mission.description);
              return (
                <div key={mission.id} className="rounded-[20px] border border-[#eadfce] bg-[#fbf6ef] p-4 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[#22304a]">{mission.title}</p>
                      <p className="mt-1 text-[#5f6b7a]">{mission.program?.title ?? "Global"} - {mission.status}</p>
                      {sunnahTracker ? <p className="mt-1 text-xs font-semibold uppercase tracking-[0.14em] text-[#2f6b4b]">Sunnah tracker template</p> : null}
                      {sunnahDetails?.description ? <p className="mt-1 text-xs leading-5 text-[#6d7785]">{sunnahDetails.description}</p> : null}
                      <p className="mt-1 text-xs text-[#6d7785]">
                        {mission.questions.length} item(s) - {mission.attempts.length} submission(s) - {formatDate(mission.createdAt)}
                      </p>
                    </div>
                    <form action={deleteMission}>
                      <input type="hidden" name="missionId" value={mission.id} />
                      <button className="rounded-full border border-[#efb3b3] bg-white px-3 py-1.5 text-xs font-semibold text-[#b24646]">Delete</button>
                    </form>
                  </div>
                  {sunnahTracker ? (
                    <details className="mt-4 rounded-2xl border border-[#d8e3ed] bg-white p-4">
                      <summary className="cursor-pointer font-semibold text-[#0f4d81]">Edit tracker tasks and artwork</summary>
                      <form action={updateSunnahTracker} className="mt-4 grid gap-4">
                        <input type="hidden" name="missionId" value={mission.id} />
                        <label className="grid gap-2 font-semibold text-[#22304a]">Tracker title<input name="title" defaultValue={mission.title} className="rounded-xl border border-[#d8e3ed] px-3 py-2" /></label>
                        <label className="grid gap-2 font-semibold text-[#22304a]">Parent note<textarea name="description" rows={2} defaultValue={sunnahDetails?.description || ""} className="rounded-xl border border-[#d8e3ed] px-3 py-2" /></label>
                        <SunnahTrackerTaskBuilder initialTasks={mission.questions.map((question) => ({ id: question.id, prompt: sunnahTaskLabel(question.prompt), iconKey: sunnahTaskIcon(question.meta, question.prompt).key }))} />
                        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_220px]">
                          <label className="grid gap-2 font-semibold text-[#22304a]">Motivational verse or Hadith<textarea name="motivationText" rows={2} defaultValue={sunnahDetails?.motivationText || DEFAULT_SUNNAH_MOTIVATION} className="rounded-xl border border-[#d8e3ed] px-3 py-2" /></label>
                          <label className="grid gap-2 font-semibold text-[#22304a]">Source<input name="motivationSource" defaultValue={sunnahDetails?.motivationSource || DEFAULT_SUNNAH_SOURCE} className="rounded-xl border border-[#d8e3ed] px-3 py-2" /></label>
                        </div>
                        <button className="w-fit rounded-full bg-[#0f4d81] px-5 py-2.5 font-semibold text-white">Save tracker changes</button>
                      </form>
                    </details>
                  ) : null}
                </div>
              );
            })}
            {!missions.length ? (
              <p className="rounded-2xl bg-[#fbf6ef] px-4 py-4 text-sm leading-7 text-[#6b7482]">Created missions will appear here.</p>
            ) : null}
          </div>
        </TeacherSection>
      </div>
    </TeacherDashboardFrame>
  );
}

