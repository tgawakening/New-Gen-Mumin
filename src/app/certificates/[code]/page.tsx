import Link from "next/link";
import { CertificateManagement } from "@/components/dashboard/teacher/CertificateManagement";
import { certificateNames, weeklyCertificateTitle } from "@/lib/community/certificate-group-display";
import { recognitionDate } from "@/lib/community/recognition-date";
import { canAwardWeeklyCertificates, canManageWeeklyCertificates, weeklyCertificateSignatory } from "@/lib/teacher/recognition-permissions";
import { RecognitionCertificate } from "@/components/dashboard/RecognitionCertificate";
import { recognitionWeekLabel } from "@/lib/community/recognition-week";
import { notFound, redirect } from "next/navigation";
import { CertificateActions } from "@/components/dashboard/CertificateActions";
import { getCurrentSession } from "@/lib/auth/session";
import { qabilaProfile } from "@/lib/community/qabilas";
import { db } from "@/lib/db";
type Props = { params: Promise<{ code: string }>; searchParams?: Promise<{ updated?: string; error?: string; manage?: string }> };
export default async function CertificatePage({ params, searchParams }: Props) {
  const session = await getCurrentSession(); if (!session) redirect("/auth/login");
  const { code } = await params;
  const managementStatus = searchParams ? await searchParams : {};
  const award = await db.recognitionAward.findUnique({ where: { certificateCode: code }, include: { additionalRecipients: { include: { student: { include: { user: true, parents: { include: { parent: true } } } } } }, secondStudent: { include: { user: true, parents: { include: { parent: true } } } }, student: { include: { user: true, parents: { include: { parent: true } }, houseMembership: true, registrationStudents: { orderBy: { createdAt: "desc" }, take: 1, select: { gender: true } } } } } });
  if (!award || (!award.isPublic && session.user.role !== "ADMIN" && !canAwardWeeklyCertificates(session.user)) || award.revokedAt) notFound();
  if (session.user.role === "COMMUNICATIONS" && award.badgeKey !== "MUMIN_OF_WEEK") notFound();
  const recipients = [award.student, ...(award.secondStudent ? [award.secondStudent] : []), ...(award.additionalRecipients ?? []).map(recipient => recipient.student)];
  const allowed = session.user.role === "ADMIN" || session.user.role === "TEACHER" || canAwardWeeklyCertificates(session.user) || recipients.some(student => student.userId === session.user.id || student.parents.some((link) => link.parent.userId === session.user.id)); if (!allowed) notFound();
  const teacher = award.awardedByUserId ? await db.user.findUnique({ where: { id: award.awardedByUserId }, select: { firstName: true, lastName: true, email: true } }) : null;
  const shared = recipients.length > 1;
  const names = certificateNames(award.recipientName, recipients.map(student => student.displayName || `${student.user.firstName} ${student.user.lastName ?? ""}`.trim()));
  const name = shared ? award.groupName?.trim() || "Our weekly achievers" : award.recipientName?.trim() || names[0] || "Student";
  const teacherName = weeklyCertificateSignatory(teacher);
  const qabila = qabilaProfile(award.student.houseMembership?.qabilaGroup);
  const gender = award.student.registrationStudents[0]?.gender?.trim().toLowerCase() ?? "";
  const girl = ["girl", "female", "f"].includes(gender);
  const boy = ["boy", "male", "m"].includes(gender);
  const kind = award.certificateKind === "girl" || award.certificateKind === "boy" ? award.certificateKind : girl ? "girl" : boy ? "boy" : qabila?.gender === "GIRLS" ? "girl" : qabila?.gender === "BOYS" ? "boy" : "neutral";
  const weekly = Boolean(award.featuredWeek) || award.badgeKey === "MUMIN_OF_WEEK";
  const weeklyTitle = weeklyCertificateTitle(kind, recipients.length);
  const title = weekly ? weeklyTitle : "Certificate of Character";
  const recognition = award.badgeKey === "MUMIN_OF_WEEK" || ["Mumin of the Week", "Mumina of the Week", "Mumins of the Week", "Muminas of the Week"].includes(award.title) ? weeklyTitle : award.title;
  const manage = award.badgeKey === "MUMIN_OF_WEEK" && canManageWeeklyCertificates(session.user);
  const historyHref = session.user.role === "ADMIN" ? "/admin/rewards/history?tab=recognition" : session.user.role === "COMMUNICATIONS" ? "/communications/recognition" : "/teacher/recognition?tab=certificate";
  return <main className="min-h-screen bg-[#edf1f3] px-3 py-6 sm:p-8 print:bg-white print:p-0">{manage && <section id="certificate-management" className="mx-auto mb-5 max-w-4xl space-y-3 rounded-2xl border border-[#d8e3ed] bg-white p-4 print:hidden">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold text-[#22304a]">Manage certificate</h2><Link href={historyHref} className="text-sm font-semibold text-[#24466e] underline">Back to certificate history</Link></div>
    {managementStatus.updated && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm text-green-800">Certificate updated. Preview the corrected artwork below.</p>}
    {managementStatus.error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{managementStatus.error}</p>}
    <CertificateManagement id={award.id} recipientName={shared ? names.join(" & ") : name} evidence={award.evidence ?? ""} featuredWeek={award.featuredWeek} certificateKind={award.certificateKind} groupName={award.groupName} recipientCount={recipients.length} previewCode={award.certificateCode} initialOpen={managementStatus.manage === "edit" || managementStatus.manage === "delete" ? managementStatus.manage : undefined}/>
  </section>}<div className="overflow-x-auto" data-certificate-preview><RecognitionCertificate kind={kind} name={name} recipientNames={shared ? names : undefined} title={title} recognition={recognition} evidence={award.evidence ?? award.description ?? "In recognition of your effort, growth and beautiful character."} week={award.featuredWeek ? recognitionWeekLabel(award.featuredWeek) : undefined} date={new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Asia/Karachi" }).format(recognitionDate(award))} teacher={teacherName} code={award.certificateCode} qabila={shared ? undefined : qabila?.name} /></div><CertificateActions filename={name + " " + (weekly ? weeklyTitle : award.title)}/></main>;
}

