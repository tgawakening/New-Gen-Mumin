import { canManageWeeklyCertificates } from "@/lib/teacher/recognition-permissions";
import { readPointPeriodTotals } from "@/lib/community/point-period-totals";
import { AdminBadgePreview } from "@/components/badges/AdminBadgePreview";
import Image from "next/image";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Award, ChevronDown, Clock3, Sparkles, TrendingUp, Trophy } from "lucide-react";

import { AdminLoginModal } from "@/components/admin/AdminLoginModal";
import { ActionToast } from "@/components/dashboard/ActionToast";
import { ActivityShortcutLink } from "@/components/dashboard/family/ActivityShortcutLink";
import { getCurrentSession } from "@/lib/auth/session";
import { QABILA_NAMES, canonicalQabilaName, qabilaProfile } from "@/lib/community/qabilas";
import { readContributionEvents } from "@/lib/community/qabila-history";
import { QabilaContributionExplorer } from "@/components/dashboard/family/QabilaContributionExplorer";
import { HOUSE_UNLOCKS } from "@/lib/community/recognition";
import { db } from "@/lib/db";
import { repairQabilaDuplicates } from "@/lib/community/qabila-duplicates";
import { getAdminQabilaMemberships, groupQabilaMembers } from "@/lib/admin/qabila-members";

type Props = { searchParams?: Promise<{ notice?: string; tone?: string; qabila?: string }> };
const go = (notice: string, tone: "success" | "error" = "success") => "/admin/rewards?" + new URLSearchParams({ notice, tone });
const studentName = (student: { displayName: string | null; user: { firstName: string; lastName: string | null } }) => student.displayName || `${student.user.firstName} ${student.user.lastName || ""}`.trim();
const dayMs = 24 * 60 * 60 * 1000;

export default async function Page({ searchParams }: Props) {
  const session = await getCurrentSession();
  if (!session || session.user.role !== "ADMIN") {
    return <AdminLoginModal returnTo="/admin/rewards" />;
  }
  await repairQabilaDuplicates();
  const params = searchParams ? await searchParams : {};
  const requestedQabila = canonicalQabilaName(params.qabila);
  const activeQabila = requestedQabila || QABILA_NAMES[0];
  const now = new Date();
  const weekStart = new Date(now.getTime() - 7 * dayMs);
  const dayStart = new Date(now.getTime() - dayMs);

  const [totals, existingUnlocks] = await Promise.all([
    db.housePointLedger.groupBy({ by: ["houseId"], _sum: { points: true } }),
    db.houseUnlock.findMany({ select: { houseId: true, milestone: true } }),
  ]);
  const existingKeys = new Set(existingUnlocks.map((item) => JSON.stringify([item.houseId, item.milestone])));
  const missingUnlocks = totals.flatMap((row) => HOUSE_UNLOCKS
    .filter((item) => (row._sum.points ?? 0) >= item.milestone && !existingKeys.has(JSON.stringify([row.houseId, item.milestone])))
    .map((item) => ({ houseId: row.houseId, ...item, unlockedAt: now })));
  if (missingUnlocks.length) {
    await db.houseUnlock.createMany({ data: missingUnlocks, skipDuplicates: true });
  }

  const [studentPointTotals, memberships, recentLedger, awards, unlocks, rewardNotifications, weeklyTotals, dailyTotals] = await Promise.all([
    db.housePointLedger.groupBy({ by: ["studentId"], _sum: { points: true } }),
    getAdminQabilaMemberships(),
    db.housePointLedger.findMany({ orderBy: { awardedAt: "desc" }, take: 300, include: { student: { include: { user: true, houseMembership: true } } } }),
    db.recognitionAward.findMany({ orderBy: { awardedAt: "desc" }, take: 150, include: { student: { include: { user: true, houseMembership: { include: { house: true } } } } } }),
    db.houseUnlock.findMany({ orderBy: [{ claimedAt: "asc" }, { unlockedAt: "desc" }], include: { house: true } }),
    db.notification.findMany({ where: { userId: session.user.id, readAt: null, href: { startsWith: "/admin/rewards" } }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, title: true, body: true, href: true } }),
    readPointPeriodTotals(weekStart, now),
    readPointPeriodTotals(dayStart, now),
  ]);

  const memberGroups = groupQabilaMembers(memberships);
  const membershipByStudent = new Map(memberships.map((membership) => [membership.studentId, canonicalQabilaName(membership.qabilaGroup)]));
  const qabilaTotals = new Map(QABILA_NAMES.map((qabila) => [qabila, 0]));
  for (const row of studentPointTotals) {
    const qabila = membershipByStudent.get(row.studentId);
    if (qabila) qabilaTotals.set(qabila, (qabilaTotals.get(qabila) ?? 0) + (row._sum.points ?? 0));
  }

  const unreadByQabila = new Map(QABILA_NAMES.map((qabila) => [qabila, [] as string[]]));
  for (const notification of rewardNotifications) {
    try {
      const qabila = canonicalQabilaName(new URL(notification.href || "", "https://genmumin.local").searchParams.get("qabila"));
      if (qabila) unreadByQabila.set(qabila, [...(unreadByQabila.get(qabila) ?? []), notification.id]);
    } catch {}
  }

  const summaries = QABILA_NAMES.map((qabila) => {
    const activity = recentLedger.filter((entry) => canonicalQabilaName(entry.student.houseMembership?.qabilaGroup) === qabila);
    const qabilaAwards = awards.filter((award) => canonicalQabilaName(award.student.houseMembership?.qabilaGroup) === qabila);
    return {
      name: qabila,
      profile: qabilaProfile(qabila)!,
      points: qabilaTotals.get(qabila) ?? 0,
      weeklyGrowth: weeklyTotals.filter(entry => membershipByStudent.get(entry.studentId) === qabila).reduce((sum, entry) => sum + entry.points, 0),
      activityToday: dailyTotals.filter(entry => membershipByStudent.get(entry.studentId) === qabila).reduce((sum, entry) => sum + entry.entries, 0),
      badges: qabilaAwards.filter((award) => !award.revokedAt).length,
      members: memberships.filter((membership) => canonicalQabilaName(membership.qabilaGroup) === qabila).length,
      unreadIds: unreadByQabila.get(qabila) ?? [],
      latest: activity[0] || null,
    };
  });
  const activeSummary = summaries.find((summary) => summary.name === activeQabila)!;
  const historyMembers = memberships.filter(entry => canonicalQabilaName(entry.qabilaGroup) === activeQabila)
    .map(entry => ({ id: entry.studentId, name: studentName(entry.student) }));
  const [activeLedger, certificatePreview] = await Promise.all([
    readContributionEvents(historyMembers, now, 5),
    readContributionEvents(historyMembers, now, 1, 0, "certificates"),
  ]);
  const activeAwards = awards.filter((award) => canonicalQabilaName(award.student.houseMembership?.qabilaGroup) === activeQabila).slice(0, 24);
  const overallPoints = summaries.reduce((sum, item) => sum + item.points, 0);
  const overallGrowth = summaries.reduce((sum, item) => sum + item.weeklyGrowth, 0);
  const todayActivity = summaries.reduce((sum, item) => sum + item.activityToday, 0);
  const overviewMetrics: Array<{ label: string; value: string | number; icon: typeof Trophy }> = [
    { label: "All Qabila points", value: overallPoints, icon: Trophy },
    { label: "Growth · 7 days", value: `+${overallGrowth}`, icon: TrendingUp },
    { label: "Activities · 24 hours", value: todayActivity, icon: Sparkles },
    { label: "Active badges", value: awards.filter((award) => !award.revokedAt).length, icon: Award },
  ];

  async function revoke(formData: FormData) {
    "use server";
    const admin = await getCurrentSession();
    if (!admin || admin.user.role !== "ADMIN") redirect("/admin");
    const id = String(formData.get("awardId") || "");
    const award = await db.recognitionAward.findUnique({ where: { id }, include: { additionalRecipients: true } });
    if (!award) redirect(go("Recognition not found.", "error"));
    if (award.revokedAt) redirect(go("Recognition was already revoked.", "error"));
    await db.$transaction(async (tx) => {
      await tx.recognitionAward.update({ where: { id }, data: { isPublic: false, revokedAt: new Date(), revokedByUserId: admin.user.id } });
      const original = await tx.housePointLedger.findFirst({ where: { studentId: award.studentId, sourceId: id, sourceType: "RECOGNITION_" + award.badgeKey } });
      const reversed = await tx.housePointLedger.findFirst({ where: { studentId: award.studentId, sourceId: id, sourceType: "RECOGNITION_REVERSAL" } });
      if (original && !reversed && original.points > 0) await tx.housePointLedger.create({ data: { houseId: original.houseId, studentId: original.studentId, points: -original.points, reason: "Revoked: " + award.title, sourceType: "RECOGNITION_REVERSAL", sourceId: id } });
      for (const recipientId of [...(award.secondStudentId ? [award.secondStudentId] : []), ...award.additionalRecipients.map(recipient => recipient.studentId)]) {
        const originalShare = await tx.housePointLedger.findFirst({ where: { studentId: recipientId, sourceId: id, sourceType: "RECOGNITION_MUMIN_OF_WEEK" } });
        const reversedShare = await tx.housePointLedger.findFirst({ where: { studentId: recipientId, sourceId: id, sourceType: "RECOGNITION_REVERSAL" } });
        if (originalShare && !reversedShare && originalShare.points > 0) await tx.housePointLedger.create({ data: { houseId: originalShare.houseId, studentId: originalShare.studentId, points: -originalShare.points, reason: "Revoked: " + award.title, sourceType: "RECOGNITION_REVERSAL", sourceId: id } });
      }
      if (award.beneficiaryStudentId) {
        const other = await tx.housePointLedger.findFirst({ where: { studentId: award.beneficiaryStudentId, sourceId: id, sourceType: { startsWith: "CROSS_HOUSE_" } } });
        const undone = await tx.housePointLedger.findFirst({ where: { studentId: award.beneficiaryStudentId, sourceId: id, sourceType: "CROSS_HOUSE_REVERSAL" } });
        if (other && !undone && other.points > 0) await tx.housePointLedger.create({ data: { houseId: other.houseId, studentId: other.studentId, points: -other.points, reason: "Revoked cross-Qabila award: " + award.title, sourceType: "CROSS_HOUSE_REVERSAL", sourceId: id } });
      }
    });
    revalidatePath("/admin/rewards");
    revalidatePath("/student/rewards");
    revalidatePath("/parent/rewards");
    redirect(go("Recognition revoked and awarded points safely reversed."));
  }


  async function creditOfflineQuiz(formData: FormData) {
    "use server";
    const admin = await getCurrentSession();
    if (!admin || admin.user.role !== "ADMIN") redirect("/admin");
    const studentId = String(formData.get("studentId") || "");
    const day = String(formData.get("assessmentDay") || "");
    const title = String(formData.get("assessmentTitle") || "").trim().replace(/\s+/g, " ");
    const points = Number(formData.get("points"));
    const basis = String(formData.get("basis") || "");
    const now = new Date();
    const start = new Date(day + "T00:00:00+05:00");
    const end = new Date(start.getTime() + dayMs);
    const today = new Date(now.getTime() + 5 * 3600000).toISOString().slice(0, 10);
    if (!studentId || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(+start) ||
        new Date(+start + 5 * 3600000).toISOString().slice(0, 10) !== day || day > today ||
        !title || title.length > 70 || !Number.isInteger(points) || points < 1 || points > 1000 ||
        !["Marked work", "Teacher-confirmed", "Parent-reported"].includes(basis) ||
        formData.get("confirmed") !== "yes") {
      redirect(go("Check the learner, date, assessment, evidence basis, points and confirmation.", "error"));
    }
    // Preserve the original assessment date in the ledger and the posting date in the reason.
    // A single offline quiz credit per learner/day is deliberately conservative; review further cases separately.
    const sourceId = "offline-quiz:" + day;
    const reason = title + " (offline quiz; " + basis + "; posted " + today + ")";
    let result: { notice: string; tone: "success" | "error" };
    try {
      result = await db.$transaction(async (tx) => {
        const membership = await tx.houseMembership.findUnique({ where: { studentId } });
        if (!membership || !canonicalQabilaName(membership.qabilaGroup)) {
          return { notice: "Choose a learner with an assigned Qabila.", tone: "error" as const };
        }
        const existing = await tx.housePointLedger.findFirst({
          where: {
            studentId, points: { gt: 0 },
            AND: [
              { OR: [{ sourceType: { startsWith: "QUIZ" } }, { sourceType: "TEACHER_LIVE_QUIZ_ANSWER" }] },
              { OR: [{ awardedAt: { gte: start, lt: end } }, { reason: { contains: title } }, { sourceType: "QUIZ_OFFLINE", sourceId }] },
            ],
          },
          select: { id: true },
        });
        if (existing) return { notice: "A potential matching quiz credit already exists. Review complete history before awarding more points.", tone: "error" as const };
        const inserted = await tx.housePointLedger.createMany({
          data: [{ studentId, houseId: membership.houseId, points, reason, sourceType: "QUIZ_OFFLINE", sourceId,
            awardedAt: day === today ? now : new Date(start.getTime() + 12 * 3600000) }],
          skipDuplicates: true,
        });
        return inserted.count === 1
          ? { notice: "Offline quiz credit saved for " + day + ": +" + points + " Qabila points.", tone: "success" as const }
          : { notice: "This learner already has an offline quiz credit for this date. No points added.", tone: "error" as const };
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      console.error("Offline quiz credit failed", error);
      redirect(go("Points were not confirmed as saved. Review complete history before retrying.", "error"));
    }
    revalidatePath("/admin/rewards");
    revalidatePath("/admin/rewards/history");
    revalidatePath("/student/rewards");
    revalidatePath("/parent/rewards");
    redirect(go(result.notice, result.tone));
  }

  async function claim(formData: FormData) {
    "use server";
    const admin = await getCurrentSession();
    if (!admin || admin.user.role !== "ADMIN") redirect("/admin");
    await db.houseUnlock.update({ where: { id: String(formData.get("unlockId") || "") }, data: { claimedAt: new Date() } });
    revalidatePath("/admin/rewards");
    redirect(go("Qabila reward marked as delivered."));
  }

  return <main className="min-h-screen bg-[#edf2f6] py-6"><div className="section-container space-y-5">
    <ActionToast message={params.notice} tone={params.tone} />
    <header className="overflow-hidden rounded-[28px] bg-[#172842] p-6 text-white shadow-lg">
      <div className="flex flex-wrap items-start justify-between gap-5"><div><p className="text-xs font-bold uppercase tracking-[.22em] text-[#f4bd72]">Admin reward intelligence</p><h1 className="mt-2 text-3xl font-black">Qabila House Points & Recognition</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-[#cfdaea]">One transparent view of verified point growth, student contributions, automatic badges, and teacher-awarded recognition.</p></div><div className="flex gap-2"><Link href={`/admin/rewards/history?qabila=${encodeURIComponent(activeQabila)}`} className="rounded-full bg-amber-300 px-4 py-2 text-sm font-bold text-[#172842]">Complete history</Link><Link href="/admin/community" className="rounded-full border border-white/25 px-4 py-2 text-sm font-bold">Community</Link><Link href="/admin" className="rounded-full bg-white px-4 py-2 text-sm font-bold text-[#172842]">Admin home</Link></div></div>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{overviewMetrics.map(({ label, value, icon: Icon }) => <div key={label} className="rounded-2xl bg-white/10 p-4"><Icon className="h-5 w-5 text-[#ffd17c]"/><p className="mt-2 text-2xl font-black">{String(value)}</p><p className="text-xs text-white/65">{label}</p></div>)}</div>
    </header>

    <section className="rounded-[26px] border border-[#dce4ed] bg-white p-4 shadow-sm sm:p-5">
      <div><p className="text-xs font-bold uppercase tracking-[.2em] text-[#b66922]">Qabila tabs</p><h2 className="mt-1 text-xl font-black text-[#22304a]">Choose a Qabila to review</h2><p className="mt-1 text-sm text-[#617184]">Red counts identify recent unread reward activity. Hover a tab for its latest contribution.</p></div>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">{summaries.map((summary) => <ActivityShortcutLink key={summary.name} href={`/admin/rewards?qabila=${encodeURIComponent(summary.name)}`} notificationIds={summary.unreadIds} alertText={summary.latest ? `${studentName(summary.latest.student)}: +${summary.latest.points} · ${summary.latest.reason}` : "No recent point activity"} className={`relative block rounded-[22px] border p-4 transition hover:-translate-y-0.5 hover:shadow-md ${summary.name === activeQabila ? "shadow-md" : "bg-[#fbfcfe]"}`}>
        <div className="flex items-center gap-3"><Image src={summary.profile.image} alt={`${summary.name} profile`} width={52} height={52} className="h-13 w-13 rounded-full object-cover"/><div className="min-w-0"><p className="truncate font-black text-[#22304a]">{summary.name}</p><p className="text-xs text-[#617184]">{summary.profile.mentor}</p></div></div>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center"><div><p className="font-black text-[#22304a]">{summary.points}</p><p className="text-[10px] text-[#718096]">points</p></div><div><p className="font-black text-[#2f7a4f]">+{summary.weeklyGrowth}</p><p className="text-[10px] text-[#718096]">7 days</p></div><div><p className="font-black text-[#22304a]">{summary.badges}</p><p className="text-[10px] text-[#718096]">badges</p></div></div>
      </ActivityShortcutLink>)}</div>
    </section>

    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[
      ["Current points", activeSummary.points, "Verified collective total"], ["Seven-day growth", `+${activeSummary.weeklyGrowth}`, "Net ledger movement"], ["Qabila members", activeSummary.members, "Current team membership"], ["Recognition earned", activeSummary.badges, "Active badges and awards"],
    ].map(([label, value, hint]) => <div key={String(label)} className="rounded-[22px] border border-[#dce4ed] bg-white p-5"><p className="text-3xl font-black text-[#22304a]">{String(value)}</p><p className="mt-1 font-bold text-[#46566a]">{String(label)}</p><p className="mt-1 text-xs text-[#7a8797]">{String(hint)}</p></div>)}</section>


    <section id="offline-quiz-credit" className="rounded-[26px] border border-[#dce4ed] bg-white p-5 shadow-sm">
      <h2 className="text-xl font-black text-[#22304a]">Credit an offline quiz</h2>
      <p className="mt-2 text-sm text-[#617184]">For assessments completed outside the portal. Credits count toward Qabila totals on the selected Pakistan date. This does not create an academic result or a quiz attempt. Review existing points first; duplicate or potentially matching credits are blocked.</p>
      <form action={creditOfflineQuiz} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="grid gap-1 text-sm font-semibold">Learner<select required name="studentId" defaultValue="" className="min-w-0 rounded-xl border border-[#dce4ed] bg-white p-3"><option value="" disabled>Choose learner</option>{memberGroups.map(group => <optgroup key={group.name} label={group.name}>{group.members.map(member => <option key={member.studentId} value={member.studentId}>{member.name}</option>)}</optgroup>)}</select></label>
        <label className="grid gap-1 text-sm font-semibold">Assessment date (PKT)<input type="date" name="assessmentDay" required max={new Date(now.getTime() + 5 * 3600000).toISOString().slice(0, 10)} className="rounded-xl border border-[#dce4ed] bg-white p-3"/></label>
        <label className="grid gap-1 text-sm font-semibold">Assessment title<input name="assessmentTitle" required maxLength={70} placeholder="e.g. Arabic test" className="rounded-xl border border-[#dce4ed] bg-white p-3"/></label>
        <label className="grid gap-1 text-sm font-semibold">Qabila points<input type="number" min={1} max={1000} step={1} name="points" required className="rounded-xl border border-[#dce4ed] bg-white p-3"/></label>
        <label className="grid gap-1 text-sm font-semibold">Evidence basis<select required name="basis" defaultValue="" className="rounded-xl border border-[#dce4ed] bg-white p-3"><option value="" disabled>Select evidence</option><option>Marked work</option><option>Teacher-confirmed</option><option>Parent-reported</option></select></label>
        <label className="flex items-center gap-2 self-end rounded-xl border border-[#dce4ed] p-3 text-sm"><input type="checkbox" name="confirmed" value="yes" required/> I reviewed the date, learner and existing credits.</label>
        <div className="sm:col-span-2 lg:col-span-3"><button className="rounded-full bg-[#22304a] px-5 py-3 text-sm font-bold text-white" type="submit">Save offline quiz credit</button></div>
      </form>
    </section>

    <section id="qabila-members" className="rounded-[26px] border border-[#dce4ed] bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><h2 className="text-xl font-black text-[#22304a]">Qabila member lists</h2><p className="mt-2 max-w-3xl text-sm text-[#617184]">All assigned learner records, including learners with no points. These are the records counted on the leaderboard; inactive or test accounts are not automatically excluded.</p></div>
        <a href="/api/admin/rewards/members/export" className="rounded-full bg-[#22304a] px-5 py-3 text-sm font-bold text-white">Download all members (CSV)</a>
        <a href="/api/admin/rewards/members/diagnostics" className="rounded-full border border-[#dce4ed] px-5 py-3 text-sm font-bold text-[#22304a]">Download duplicate check</a>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">{memberGroups.map((group) => <details key={group.name} open={group.name === activeQabila} className="min-w-0 rounded-2xl border border-[#dce4ed] p-4">
        <summary className="cursor-pointer font-bold text-[#22304a]">{group.name} ? {group.members.length} learners ? View members</summary>
        <ol className="mt-4 list-decimal space-y-3 pl-5">{group.members.map((member) => <li key={member.studentId} className="text-sm text-[#22304a]"><span className="break-words font-semibold">{member.name}</span><span className="block text-xs text-[#617184]">{member.role} ? Account: {member.accountStatus}</span><span className="block break-all text-xs text-[#617184]">Learner ID: {member.studentId}</span></li>)}</ol>
        {!group.members.length ? <p className="mt-3 text-sm text-[#617184]">No learners assigned yet.</p> : null}
      </details>)}</div>
    </section>

    <div className="grid gap-5 xl:grid-cols-[1.25fr_.75fr]">
      <section className="rounded-[26px] border border-[#dce4ed] bg-white p-5 shadow-sm"><div className="flex items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.2em] text-[#b66922]">Point ledger</p><h2 className="mt-1 text-xl font-black text-[#22304a]">Student contributions</h2></div><Clock3 className="h-7 w-7 text-[#d28738]"/></div><p className="mt-2 text-sm text-[#617184]">Tracker entries are grouped by learner and tracker date. Open the history to see all dates and certificate credits.</p><div className="mt-4"><QabilaContributionExplorer qabila={activeQabila} highlighted preview={activeLedger} certificatePreview={certificatePreview}/></div></section>
      <section className="rounded-[26px] border border-[#dce4ed] bg-white p-5 shadow-sm"><div><p className="text-xs font-bold uppercase tracking-[.2em] text-[#7a4bb5]">Badges & recognition</p><h2 className="mt-1 text-xl font-black text-[#22304a]">Recent awards</h2></div><div className="mt-4 space-y-3">{activeAwards.map((award) => <article id={`award-${award.id}`} key={award.id} className={`rounded-2xl border p-4 ${award.revokedAt ? "border-[#efcaca] bg-[#fff5f5]" : "border-[#ddd2ef] bg-[#faf7ff]"}`}><div className="flex gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#eee5fb] text-[#7546ad]"><Award className="h-5 w-5"/></span><div><p className="font-black text-[#22304a]">{award.title}</p><p className="text-sm font-semibold text-[#5e6d80]">{studentName(award.student)}</p></div></div><p className="mt-3 text-sm leading-5 text-[#697789]">{award.evidence || award.description}</p>{!award.revokedAt && award.isPublic && <AdminBadgePreview code={award.certificateCode} name={award.recipientName || studentName(award.student)} title={award.title} badgeKey={award.badgeKey} reason={award.evidence || award.description} qabila={award.student.houseMembership?.qabilaGroup} date={new Intl.DateTimeFormat("en-GB",{dateStyle:"medium",timeZone:"Asia/Karachi"}).format(award.awardedAt)}/>}{award.badgeKey === "MUMIN_OF_WEEK" && !award.revokedAt && canManageWeeklyCertificates(session.user) && <div className="mt-3 flex flex-wrap gap-2"><Link href={`/certificates/${award.certificateCode}?manage=edit#certificate-management`} className="rounded-full border border-[#c8d5e3] bg-white px-4 py-2 text-xs font-bold text-[#24466e]">Edit certificate</Link><Link href={`/certificates/${award.certificateCode}?manage=delete#certificate-management`} className="rounded-full border border-[#efb3b3] bg-white px-4 py-2 text-xs font-bold text-[#b24646]">Delete certificate</Link></div>}<div className="mt-3 flex items-center justify-between text-[11px] text-[#8792a0]"><span>{award.sourceType === "AUTOMATIC" ? "Automatic" : "Teacher/Admin"}</span><span>{award.awardedAt.toLocaleDateString("en-GB")}</span></div></article>)}{!activeAwards.length ? <p className="rounded-2xl bg-[#faf7ff] p-5 text-sm text-[#617184]">No recognition recorded for this Qabila yet.</p> : null}</div></section>
    </div>

    <details className="rounded-[26px] border border-[#dce4ed] bg-white p-5"><summary className="flex cursor-pointer list-none items-center justify-between font-black text-[#22304a] [&::-webkit-details-marker]:hidden"><span>Reward governance & audit controls</span><ChevronDown className="h-5 w-5"/></summary><p className="mt-2 text-sm text-[#617184]">Administrative delivery and reversal tools are kept here to preserve a clear monitoring view.</p>
      <div className="mt-5 grid gap-5 xl:grid-cols-2"><section><h3 className="font-black text-[#22304a]">Unlocked Qabila rewards</h3><div className="mt-3 space-y-3">{unlocks.map((unlock) => <div key={unlock.id} className="flex items-center justify-between gap-3 rounded-2xl bg-[#fbf6ef] p-4"><div><p className="font-bold">{unlock.title}</p><p className="text-xs text-[#617184]">{unlock.milestone} points · {unlock.claimedAt ? "Delivered" : "Awaiting delivery"}</p></div>{!unlock.claimedAt ? <form action={claim}><input type="hidden" name="unlockId" value={unlock.id}/><button className="rounded-full bg-[#2f6b4b] px-3 py-2 text-xs font-bold text-white">Mark delivered</button></form> : null}</div>)}</div></section>
      <section><h3 className="font-black text-[#22304a]">Recognition audit</h3><div className="mt-3 max-h-[520px] space-y-3 overflow-auto">{awards.map((award) => <div key={award.id} className="rounded-2xl border p-4"><p className="font-bold text-[#22304a]">{award.title} · {studentName(award.student)}</p><p className="mt-1 text-xs text-[#617184]">{award.student.houseMembership?.qabilaGroup || "No Qabila"} · {award.revokedAt ? "Revoked" : "Active"}</p>{!award.revokedAt ? <form action={revoke} className="mt-3"><input type="hidden" name="awardId" value={award.id}/><button className="rounded-full border border-[#efb3b3] px-3 py-1.5 text-xs font-bold text-[#b24646]">Revoke & reverse</button></form> : null}</div>)}</div></section></div>
    </details>
  </div></main>;
}
