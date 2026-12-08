import { loadStudentHomeExtras } from "@/lib/dashboard/student-home-extras";
import { FeeFreeAccessNotice } from "@/components/dashboard/family/FeeFreeAccessNotice";
import { weeklyRecognitionFilter } from "@/lib/community/recognition-week";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getCurrentSession, getDashboardHome } from "@/lib/auth/session";
import { buildTrackedZoomJoinUrl } from "@/lib/live-classes/attendance";
import { db } from "@/lib/db";
import { getStudentDashboardData } from "@/lib/dashboard/family";
import { getStudentNavItems } from "@/lib/dashboard/family-nav";
import { getStudentQuestData } from "@/lib/community/quest";
import { getStudentCommunityData } from "@/lib/community/rooms";
import { qabilaProfile } from "@/lib/community/qabilas";
import { ensureStudentLiveClassReminders, getUnreadNotifications } from "@/lib/live-classes/notifications";
import { listStudentActiveLiveQuizzes } from "@/lib/quizzes/live";
import { LiveClassCountdown } from "@/components/dashboard/family/LiveClassCountdown";
import { FamilyJourneyLinks } from "@/components/dashboard/family/FamilyJourneyLinks";
import { GrowthRecognitionGuide } from "@/components/dashboard/family/GrowthRecognitionGuide";
import { ChildCertificateSpotlight } from "@/components/dashboard/family/ChildCertificateSpotlight";
import { StudentQuestHub } from "@/components/dashboard/family/StudentQuestHub";
import {
  FamilyDashboardFrame,
  CompactList,
  SectionCard,
  formatWeekday,
} from "@/components/dashboard/family/FamilyDashboardFrame";

type StudentDashboard = NonNullable<Awaited<ReturnType<typeof getStudentDashboardData>>>;
type StudentChild = StudentDashboard["child"];
type AvatarVariant = "boy" | "girl" | "neutral";

function avatarVariantForGender(gender?: string | null): AvatarVariant {
  const normalized = gender?.trim().toLowerCase() ?? "";
  if (["female", "girl", "f"].includes(normalized)) return "girl";
  if (["male", "boy", "m"].includes(normalized)) return "boy";
  return "neutral";
}

function buildStudentQuestStats(child: StudentChild) {
  const quizAttempts = child.quizzes.reduce((sum, quiz) => sum + quiz.attempts.length, 0);
  const submittedAssignments = child.assignments.filter((assignment) =>
    ["SUBMITTED", "REVIEWED"].includes(assignment.status),
  ).length;
  const earnedBadges = new Set(child.badges.filter((badge) => badge.status === "earned").map((badge) => badge.title)).size;
  return { quizAttempts, submittedAssignments, earnedBadges };
}

function buildDailyMission(child: StudentChild, persistentMission?: { title: string; description: string | null; questions: unknown[]; basePoints: number }) {
  if (persistentMission) {
    return {
      title: persistentMission.title,
      label: "Daily mission",
      detail: `${persistentMission.questions.length} question(s) - ${persistentMission.basePoints} base points`,
      href: "/student/missions",
      progress: 35,
      action: "Open mission",
    };
  }

  const openQuiz = child.quizzes.find((quiz) => quiz.attempts.length === 0);
  if (openQuiz) {
    return {
      title: openQuiz.title,
      label: "Kahoot-style quiz mission",
      detail: `${openQuiz.questionCount} questions - ${openQuiz.totalPoints} points`,
      href: "/student/quizzes",
      progress: 30,
      action: "Start mission",
    };
  }

  const openAssignment = child.assignments.find((assignment) => !["SUBMITTED", "REVIEWED"].includes(assignment.status));
  if (openAssignment) {
    return {
      title: openAssignment.title,
      label: "Team project task",
      detail: openAssignment.dueDate ? `Due ${openAssignment.dueDate.toLocaleDateString("en-GB")}` : "No due date yet",
      href: "/student/courses",
      progress: 45,
      action: "Open task",
    };
  }

  return {
    title: "Today's Sunnah Tracker",
    label: "Daily Sunnah practice",
    detail: "Open today's tracker and submit completed tasks once",
    href: "/student/missions?type=sunnah",
    progress: 0,
    action: "Open tracker",
  };
}

export default async function StudentDashboardPage() {
  const session = await getCurrentSession();
  if (!session) redirect("/auth/login");
  if (session.user.role !== "STUDENT") redirect(getDashboardHome(session.user.role));

  const dashboard = await getStudentDashboardData(session.user.id);
  if (!dashboard) redirect("/auth/login");

  const child = dashboard.child;
  const programIds = [...new Set(child.courses.flatMap((course) => course.programIds))];
  const extras = await loadStudentHomeExtras({
    reminders: () => ensureStudentLiveClassReminders(session.user.id),
    notifications: () => getUnreadNotifications(session.user.id, 3),
    quizzes: () => listStudentActiveLiveQuizzes(session.user.id),
    quest: () => getStudentQuestData(child.id, programIds),
    community: () => getStudentCommunityData(session.user.id),
    recognition: () => db.recognitionAward.findFirst({ where: { OR: [{ studentId: child.id }, { secondStudentId: child.id }, { additionalRecipients: { some: { studentId: child.id } } }], ...weeklyRecognitionFilter("MUMIN_OF_WEEK") }, orderBy: { awardedAt: "desc" }, select: { certificateCode: true, title: true, evidence: true, student: { select: { registrationStudents: { orderBy: { createdAt: "desc" }, take: 1, select: { gender: true } } } } } }),
  });
  const { quest, community, recognition: latestChildAward } = extras;
  const notifications = extras.notifications ?? [];
  const activeLiveQuizzes = extras.quizzes ?? [];
  const nextClassRoom = child.nextClass
    ? child.courses.find((course) => course.title === child.nextClass?.title)?.roomAssignment ?? null
    : null;
  const stats = buildStudentQuestStats(child);  const qabilaRoom = community?.memberships.find((membership) => membership.room.type === "PROJECT_TEAM")?.room ?? null;
  const qabila = qabilaProfile(quest?.membership.qabilaGroup);
  const qabilaName = qabila?.name ?? (quest ? "Qabila assignment pending" : "Qabila temporarily unavailable");
  const teammates = qabila && quest ? quest.teammates.filter((member) => member.id !== child.id && member.qabilaGroup === qabila.name) : [];
  const dailyMission = buildDailyMission(child, quest?.missions[0]);
  const projectTask = child.assignments[0] ?? null;
  const classCircle = nextClassRoom ?? child.courses[0]?.roomAssignment ?? null;
  const dashboardMetrics = [
        { label: "Quizzes completed", value: String(stats.quizAttempts), hint: "Actual submitted quiz attempts." },
    { label: "Work submitted", value: String(stats.submittedAssignments), hint: "Assignments submitted or reviewed." },
    { label: "Qabila contribution", value: quest ? String(quest.studentTotal) : "—", hint: `${qabilaName} verified points.` },
    { label: "Attendance", value: child.attendanceBreakdown.some((entry) => entry.label !== "Needs confirmation" && entry.value > 0) ? `${child.attendanceRate}%` : "Pending", hint: "Confirmed class attendance." },
  ];
  const badgeItems = child.badges.slice(0, 4).map((badge, index) => ({
    label: badge.title,
    meta: badge.status === "earned" ? "Earned badge" : "In progress",
    tone: (["coral", "blue", "mint", "violet"] as const)[index % 4],
  }));
  const announcements = notifications.length
    ? notifications
    : [
        {
          id: "safe-community",
          title: "Safe community spaces",
          body: "Class circles stay supervised and age-aware. Mentor-led spaces will appear as your group opens.",
          href: "/student/schedule",
        },
      ];

  return (
    <FamilyDashboardFrame
      roleLabel="Student Dashboard"
      title={`Assalamu alaikum, ${dashboard.studentName}`}
      subtitle="Your Gen Mu'min Hub for missions, class circles, projects, badges, schedule, and weekly growth."
      navItems={getStudentNavItems()}
      pendingReason={dashboard.pendingReason}
    >
      <FeeFreeAccessNotice studentId={child.id} />
      <FamilyJourneyLinks role="student" />
      {latestChildAward ? <ChildCertificateSpotlight award={latestChildAward} childName={dashboard.studentName} childId={child.id} gender={latestChildAward.student.registrationStudents[0]?.gender} /> : null}
      {activeLiveQuizzes.length ? (
        <section className="rounded-[30px] border border-[#f7c56f] bg-[#0b1630] p-4 text-white shadow-lg sm:p-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#f7c56f]">Live quiz started</p>
              <h2 className="mt-2 text-2xl font-semibold">Your teacher has opened a quiz.</h2>
              <p className="mt-2 text-sm leading-6 text-white/75">Tap the button now. Questions will appear one by one during class.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {activeLiveQuizzes.map((liveQuiz) => (
                <Link key={liveQuiz.id} href={`/student/quizzes/live/${liveQuiz.id}`} className="rounded-full bg-white px-5 py-3 text-sm font-semibold text-[#22304a] shadow-sm">
                  Answer quiz
                </Link>
              ))}
            </div>
          </div>
        </section>
      ) : null}
      {quest ? <StudentQuestHub
        studentName={dashboard.studentName}
        roleLabel="Student Home"
        mission={dailyMission}
        houseName={qabilaName}
        houseVirtue={qabila ? `Mentored by ${qabila.mentor}` : "Mentor assignment pending"}
        houseColor={qabila?.color ?? "#22304a"}
        metrics={dashboardMetrics}
        badges={badgeItems}
        actions={[
          { label: dailyMission.action, href: dailyMission.href },
          { label: "Ask mentor", href: "/student/feedback", variant: "secondary" },
        ]}
        nextClassLabel={
          child.nextClass
            ? `${child.nextClass.title} on ${formatWeekday(child.nextClass.weekday)}`
            : "Schedule appears once assigned."
        }
        circleLabel={classCircle?.roomName ?? "Age-aware class circle opening soon."}
        avatarVariant={avatarVariantForGender(child.profile.gender)}
        points={{
          total: quest.studentTotal,
          ...quest.pointBreakdown,
          recent: quest.pointLedger.map((entry) => ({
            id: entry.id,
            points: entry.points,
            reason: entry.reason,
            sourceType: entry.sourceType,
          })),
        }}
      /> : <section role="status" className="rounded-2xl border bg-white p-5"><h2 className="font-semibold">Your dashboard summary is temporarily unavailable</h2><p className="mt-2 text-sm">Your classes are still available below.</p><Link href="/student/schedule" className="mt-3 inline-block font-semibold underline">Open class timetable</Link></section>}
      <GrowthRecognitionGuide />
      <section id="qabila-team" className="scroll-mt-6 overflow-hidden rounded-[30px] border bg-white shadow-sm" style={{ borderColor: qabila?.color ?? "#d8e3ed" }}>
        <div className="flex flex-col gap-5 p-5 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-4">{qabila ? <Image src={qabila.image} alt={`${qabila.name} Qabila`} width={80} height={80} className="h-20 w-20 shrink-0 rounded-[24px] object-cover shadow-sm"/> : <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-[24px] bg-[#eef2f7] text-2xl">?</span>}<div><p className="text-xs font-semibold uppercase tracking-[0.2em]" style={{ color: qabila?.color ?? "#617184" }}>My Qabila</p><h2 className="mt-1 text-2xl font-semibold text-[#22304a]">{qabilaName}</h2><p className="mt-1 text-sm text-[#617184]">{qabila ? `${qabila.mentor} supervises this team. Your verified contribution is ${quest?.studentTotal} points.` : "Your Qabila will appear here after assignment."}</p></div></div>
          {qabila ? <Link href="/student/community" className="shrink-0 rounded-full bg-[#22304a] px-5 py-3 text-sm font-semibold text-white">Open Qabila chat</Link> : null}
        </div>
        {qabilaRoom?.messages.length ? <div className="border-t border-[#eadfce] px-5 py-4"><div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm font-semibold text-[#22304a]">Recent Qabila messages</p><Link href="/student/community" className="text-xs font-semibold text-[#0f4d81]">Open conversation →</Link></div><div className="grid gap-2 sm:grid-cols-3">{qabilaRoom.messages.slice(0,3).map((message)=><div key={message.id} className="rounded-2xl bg-[#fbf6ef] px-3 py-3"><p className="text-xs font-semibold text-[#22304a]">{message.author.firstName}</p><p className="mt-1 line-clamp-2 text-xs leading-5 text-[#617184]">{message.body || "Voice message"}</p></div>)}</div></div> : <div className="border-t border-[#eadfce] px-5 py-4 text-sm text-[#617184]">No messages yet. <Link href="/student/community" className="font-semibold text-[#0f4d81]">Start the Qabila conversation →</Link></div>}
        {qabila ? <div className="border-t border-[#eadfce] px-5 py-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold text-[#22304a]">My Qabila teammates</p><p className="mt-1 text-xs text-[#617184]">Get to know the learners growing alongside you.</p></div><Link href="/student/community" className="text-xs font-semibold text-[#0f4d81]">See team and chat →</Link></div><div className="mt-3 flex flex-wrap gap-2"><span className="rounded-full px-3 py-2 text-xs font-semibold text-white" style={{ backgroundColor: qabila.color }}>{dashboard.studentName} (You)</span>{teammates.slice(0,18).map((member)=><span key={member.id} className="rounded-full border border-[#eadfce] bg-[#fffaf4] px-3 py-2 text-xs font-semibold text-[#22304a]">{member.name}</span>)}</div>{!teammates.length ? <p className="mt-3 text-xs text-[#617184]">Your teammates will appear here as their registrations are confirmed.</p> : null}</div> : null}
      </section>
      <div className="sr-only">
        <ul>
          {dashboardMetrics.map((metric) => (
            <li key={metric.label}>
              {metric.label}: {metric.value}. {metric.hint}
            </li>
          ))}
        </ul>
      </div>

      <section className="hidden overflow-hidden rounded-[28px] border border-[#eadfce] bg-white shadow-sm">
        <div className="grid gap-0 xl:grid-cols-[minmax(0,1.25fr)_360px]">
          <div className="bg-[#17243a] p-5 text-white sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#f2c58f]">Today&apos;s mission</p>
                <h2 className="mt-3 text-2xl font-semibold">{dailyMission.title}</h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-white/75">
                  {dailyMission.label} - {dailyMission.detail}
                </p>
              </div>
              <span className="rounded-full bg-[#eef6ff] px-3 py-1 text-xs font-semibold text-[#245d85]">{qabilaName}</span>
            </div>
            <div className="mt-6 h-3 overflow-hidden rounded-full bg-white/12">
              <div className="h-full rounded-full bg-[#f39f5f]" style={{ width: `${dailyMission.progress}%` }} />
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link
                href={dailyMission.href}
                className="rounded-full bg-[#f39f5f] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#e07e2b]"
              >
                {dailyMission.action}
              </Link>
              <Link
                href="/student/feedback"
                className="rounded-full border border-white/15 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/15"
              >
                Ask mentor
              </Link>
            </div>
          </div>
          <div className="grid content-between gap-4 bg-[#fff9f2] p-5 sm:p-7">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#c27a2c]">Quest identity</p>
              <h3 className="mt-2 text-xl font-semibold text-[#22304a]">{qabila ? `${qabila.name} path` : "Qabila path"}</h3>
              <p className="mt-2 text-sm leading-6 text-[#5f6b7a]">
                Complete missions, reflections, classes, and projects to build your rank.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                ["Missions", quest?.missions.length ?? "—"],
                ["Badges", stats.earnedBadges],
                ["Courses", child.courses.length],
              ].map(([label, value]) => (
                <div key={label} className="rounded-2xl bg-white px-3 py-3 text-center">
                  <p className="text-lg font-semibold text-[#22304a]">{value}</p>
                  <p className="mt-1 text-xs text-[#6d7785]">{label}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(300px,0.75fr)]">
        <div className="space-y-6">
          <SectionCard eyebrow="Community" title="Class circle and safe announcements" icon="sun">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <div className="rounded-[22px] bg-[#fbf6ef] p-4">
                <p className="text-sm font-semibold text-[#22304a]">
                  {classCircle?.roomName ?? child.nextClass?.title ?? "Circle opening soon"}
                </p>
                <p className="mt-2 text-sm leading-6 text-[#5f6b7a]">
                  {classCircle
                    ? `Room code ${classCircle.roomCode ?? "pending"} - mentor supervised.`
                    : "Your age-aware class circle will appear here once the room is assigned."}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#2f6b4b]">Supervised</span>
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#245d85]">Age-aware</span>
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#8a6326]">Links filtered</span>
                </div>
              </div>
              <div className="grid gap-3">
                {announcements.slice(0, 2).map((notification) => (
                  <Link
                    key={notification.id}
                    href={notification.href ?? "/student/schedule"}
                    className="rounded-[18px] border border-[#eadfce] bg-white px-4 py-3 transition hover:bg-[#fff9f2]"
                  >
                    <p className="text-sm font-semibold text-[#22304a]">{notification.title}</p>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#5f6b7a]">{notification.body}</p>
                  </Link>
                ))}
              </div>
            </div>
          </SectionCard>

          <SectionCard eyebrow="Learning" title="Missions, courses, and current work" icon="book">
            <div className={`grid gap-4 xl:grid-cols-3 ${child.accessLocked ? "opacity-60" : ""}`}>
              <CompactList
                items={child.courses.slice(0, 4).map((course) => ({
                  label: course.title,
                  meta: `${course.meetingCount} weekly slots`,
                  icon: "book",
                }))}
                emptyLabel="Courses will appear here once enrollment is active."
              />
              <CompactList
                items={child.assignments.slice(0, 4).map((assignment) => {
                  const due = assignment.dueDate ? assignment.dueDate.toLocaleDateString("en-GB") : "No due date";
                  return { label: assignment.title, meta: `${assignment.status.replace(/_/g, " ")} - ${due}`, icon: "pen" };
                })}
                emptyLabel="Tasks will appear here."
              />
              <CompactList
                items={child.quizzes.slice(0, 4).map((quiz) => {
                  const score = quiz.latestScore === null ? "Awaiting score" : `${quiz.latestScore} pts`;
                  return { label: quiz.title, meta: score, icon: "sparkles" };
                })}
                emptyLabel="Quizzes will appear here."
              />
            </div>
          </SectionCard>

          <SectionCard
            eyebrow="Team project"
            title={projectTask?.title ?? "Guided collaboration"}
            icon="gift"
            action={<Link href="/student/courses" className="text-sm font-semibold text-[#2a76aa]">Open projects</Link>}
          >
            <div className={`grid gap-4 md:grid-cols-[minmax(0,1fr)_220px] ${child.accessLocked ? "opacity-60" : ""}`}>
              <div className="rounded-[22px] bg-[#fbf6ef] p-4">
                <p className="text-sm leading-6 text-[#5f6b7a]">
                  {projectTask?.instructions ??
                    "Team projects will collect guided tasks, mentor feedback, and approved showcase work as your class progresses."}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#22304a]">
                    {projectTask?.status.replace(/_/g, " ") ?? "Not started"}
                  </span>
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#22304a]">
                    {projectTask?.dueDate ? `Due ${projectTask.dueDate.toLocaleDateString("en-GB")}` : "Deadline pending"}
                  </span>
                </div>
              </div>
              <CompactList
                items={[
                  { label: "Task list", meta: projectTask ? "Active" : "Opens with first project", icon: "check" },
                  { label: "Mentor feedback", meta: projectTask?.feedback ?? "Pending", icon: "pen" },
                  { label: "Showcase", meta: "Admin approved only", icon: "trophy" },
                ]}
                emptyLabel="Project details will appear here."
              />
            </div>
          </SectionCard>

          <SectionCard eyebrow="Updates" title="Recent teacher activity" icon="pen">
            <div className={`grid gap-3 md:grid-cols-2 ${child.accessLocked ? "opacity-60" : ""}`}>
              {child.lessonUpdates.slice(0, 4).map((update) => (
                <div key={update.id} className="rounded-[18px] bg-[#fbf6ef] p-4 text-sm">
                  <p className="font-semibold text-[#22304a]">{update.programTitle}</p>
                  <p className="mt-1 text-[#5f6b7a]">{update.topic}</p>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#6d7785]">{update.summary}</p>
                </div>
              ))}
              {!child.lessonUpdates.length ? (
                <p className="rounded-[18px] bg-[#fbf6ef] p-4 text-sm text-[#5f6b7a]">
                  Teacher updates will appear here.
                </p>
              ) : null}
            </div>
          </SectionCard>
        </div>

        <div className="space-y-6">
          <SectionCard eyebrow="Next class" title="Weekly schedule" icon="calendar">
            {child.nextClass ? (
              <div className={`rounded-[22px] bg-[#22304a] p-5 text-white ${child.accessLocked ? "opacity-60" : ""}`}>
                <p className="text-base font-semibold">{child.nextClass.title}</p>
                <p className="mt-2 text-sm text-white/80">
                  {formatWeekday(child.nextClass.weekday)} - {child.nextClass.startTime}-{child.nextClass.endTime}
                </p>
                <p className="mt-2 text-sm text-white/75">
                  {child.nextClass.provider ?? "Live class"} - {child.nextClass.timezone}
                </p>
                <LiveClassCountdown
                  startsAt={child.nextClass.nextStartsAt.toISOString()}
                  meetingUrl={child.nextClass.meetingUrl ? buildTrackedZoomJoinUrl(child.nextClass.id, child.id) : null}
                  accessLocked={child.accessLocked}
                  isLive={child.nextClass.isLive}
                />
                {nextClassRoom ? (
                  <div className="mt-4 rounded-2xl bg-white/10 p-3 text-sm">
                    <p className="font-semibold">Room/group</p>
                    <p className="mt-1 text-white/80">
                      {nextClassRoom.roomName}
                      {nextClassRoom.roomCode ? ` - ${nextClassRoom.roomCode}` : ""}
                    </p>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-sm leading-7 text-[#5f6b7a]">Your class schedule will appear here once assigned.</p>
            )}
          </SectionCard>

          <SectionCard eyebrow="Profile" title="Learner details" icon="profile">
            <div className="rounded-2xl bg-[#fbf6ef] px-4 py-4 text-sm leading-7 text-[#4d5a6b]">
              <p className="font-semibold text-[#22304a]">{child.profile.displayName}</p>
              <p className="break-all text-xs leading-5 text-[#617184]">{child.profile.email}</p>
              <p className="mt-2">Timezone - {child.profile.timezone ?? "Europe/London"}</p>
              <p>Country - {child.profile.countryName ?? "Pending"}</p>
            </div>
          </SectionCard>

          <SectionCard eyebrow="Recognition" title="Badges" icon="trophy">
            <CompactList
              items={child.badges.slice(0, 3).map((badge) => ({
                label: badge.title,
                meta: badge.status === "earned" ? "Earned" : "In progress",
                icon: "trophy",
              }))}
              emptyLabel="Badges will appear here."
            />
          </SectionCard>
        </div>
      </div>
    </FamilyDashboardFrame>
  );
}
