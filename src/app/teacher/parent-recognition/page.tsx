import { PARENT_WEEKLY_BADGE_KEYS } from "@/lib/community/parent-certificate-style";
import type { Prisma } from "@prisma/client";
import { ParentCertificateTypePicker } from "@/components/dashboard/teacher/ParentCertificateTypePicker";
import { newestRecognitionFirst } from "@/lib/community/recognition-date";
import { CommunicationsCertificateFrame } from "@/components/dashboard/communications/CommunicationsCertificateFrame";
import { getWeeklyCertificateParents } from "@/lib/teacher/weekly-certificate-parents";
import { CertificatePublicField, CertificatePublicationControl, HideWeeklyCertificates } from "@/components/dashboard/teacher/CertificatePublication";
import { certificatePublicationErrorMessage, setCertificatePublication } from "@/lib/community/certificate-publication";
import { refreshCertificatePortals } from "@/app/teacher/certificate-actions";
import { canAwardWeeklyCertificates } from "@/lib/teacher/recognition-permissions";
import { RecognitionWeekSelector } from "@/components/dashboard/teacher/RecognitionWeekSelector";
import { currentRecognitionWeek, validRecognitionWeek, recognitionWeekLabel } from "@/lib/community/recognition-week";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Download, HeartHandshake, Trash2 } from "lucide-react";
import { ActionToast } from "@/components/dashboard/ActionToast";
import { FormSubmitButton } from "@/components/dashboard/FormSubmitButton";
import { TeacherDashboardFrame, TeacherMetricGrid, TeacherSection } from "@/components/dashboard/teacher/TeacherDashboardFrame";
import { TeacherRewardWorkspaceTabs } from "@/components/dashboard/teacher/TeacherRewardWorkspaceTabs";
import { getCurrentSession, getDashboardHome } from "@/lib/auth/session";
import { MUM_CHARACTER_BADGES, awardParentRecognition } from "@/lib/community/parent-recognition";
import { pointDayKey } from "@/lib/community/point-awards";
import { db } from "@/lib/db";
import { getTeacherDashboardData } from "@/lib/teacher/dashboard";
import { getTeacherNavItems } from "@/lib/teacher/nav";
type Props={searchParams?:Promise<{awarded?:string;renamed?:string;removed?:string;error?:string;certificate?:string;visibility?:string}>};
export default async function ParentRecognitionPage({searchParams}:Props){
 const session=await getCurrentSession();if(!session)redirect("/auth/login");if(session.user.role!=="TEACHER"&&!canAwardWeeklyCertificates(session.user))redirect(getDashboardHome(session.user.role));
 if(!canAwardWeeklyCertificates(session.user))redirect("/teacher/recognition");
 const communications=session.user.role==="COMMUNICATIONS";
 const parentRecognitionPath=communications?"/communications/parent-recognition":"/teacher/parent-recognition";
 const DashboardFrame=communications?CommunicationsCertificateFrame:TeacherDashboardFrame;
 const dashboard=communications?null:await getTeacherDashboardData(session.user.id);if(!communications&&!dashboard)redirect("/teacher-registration");const params=searchParams?await searchParams:{};
 const eligibleTeacher = { user: { role: { in: ["TEACHER", "ADMIN", "COMMUNICATIONS"] }, status: { not: "SUSPENDED" } } } satisfies Prisma.TeacherProfileWhereInput;
 const teacherUser = { select: { firstName: true, lastName: true, email: true } };
 const [parents, teachers, recent] = await Promise.all([
  getWeeklyCertificateParents(session.user),
  db.teacherProfile.findMany({ where: eligibleTeacher, select: { id: true, user: teacherUser }, orderBy: [{ user: { firstName: "asc" } }, { user: { lastName: "asc" } }] }),
  db.parentRecognitionAward.findMany({ where: { revokedAt: null }, orderBy: { awardedAt: "desc" }, include: { parent: { include: { user: teacherUser } }, teacher: { include: { user: teacherUser } } } }),
 ]);

 async function award(formData: FormData) {
  "use server";
  const current = await getCurrentSession();
  if (!current || (current.user.role !== "TEACHER" && !canAwardWeeklyCertificates(current.user))) redirect("/auth/login");
  if (!canAwardWeeklyCertificates(current.user)) redirect("/teacher/recognition");
  const currentDashboard = current.user.role === "COMMUNICATIONS" ? null : await getTeacherDashboardData(current.user.id);
  if (current.user.role !== "COMMUNICATIONS" && !currentDashboard) redirect("/teacher-registration");

  const [kind, id] = String(formData.get("recipient") || "").split(":");
  const badgeKey = String(formData.get("badgeKey") || "");
  const evidence = String(formData.get("evidence") || "").trim().slice(0, 240);
  const recipientName = String(formData.get("recipientName") || "").trim().replace(/\s+/g, " ").slice(0, 80);
  const featuredWeek = String(formData.get("featuredWeek") || "");
  if (!validRecognitionWeek(featuredWeek)) redirect(parentRecognitionPath + "?error=Choose%20a%20valid%20current%20or%20past%20week.");
  const invalid = parentRecognitionPath + "?error=Choose%20an%20eligible%20recipient,%20recognition,%20and%20a%20clear%20reason.";
  if (!id || !MUM_CHARACTER_BADGES.some(badge => badge.key === badgeKey) || evidence.length < 12) redirect(invalid);

  const parent = kind === "parent" ? (await getWeeklyCertificateParents(current.user)).find(person => person.id === id) : null;
  const teacher = kind === "teacher" && PARENT_WEEKLY_BADGE_KEYS.some(key => key === badgeKey)
   ? await db.teacherProfile.findFirst({ where: { id, ...eligibleTeacher }, select: { id: true, user: teacherUser } }) : null;
  if (!parent && !teacher) redirect(invalid);
  const linked = parent?.children ?? [];
  const created = await awardParentRecognition({
   ...(teacher ? { teacherId: teacher.id } : { parentId: parent!.id }),
   badgeKey, evidence, featuredWeek,
   recipientName: recipientName || (teacher ? [teacher.user.firstName, teacher.user.lastName].filter(Boolean).join(" ").trim() || teacher.user.email : parent?.name),
   awardedByUserId: current.user.id,
   sourceId: `${current.user.id}:${badgeKey}:${featuredWeek}`,
   studentIdForPoints: badgeKey === "MUM_OF_WEEK" ? linked.find(child => child.qabilaGroup)?.id ?? linked[0]?.id : undefined,
  });
  try {
   await setCertificatePublication({ userId: current.user.id, awardId: created.id, parent: true, isPublic: formData.get("isPublic") === "on" });
  } catch (error) {
   console.error("Parent certificate publication failed", error);
   await refreshCertificatePortals();
   redirect(`${parentRecognitionPath}?certificate=${encodeURIComponent(created.certificateCode)}&error=${encodeURIComponent("Certificate saved. " + certificatePublicationErrorMessage(error))}`);
  }
  await refreshCertificatePortals();
  redirect(`${parentRecognitionPath}?awarded=1&certificate=${created.certificateCode}`);
 }

 async function rename(formData: FormData) {
  "use server";
  const current = await getCurrentSession();
  if (!current || !canAwardWeeklyCertificates(current.user)) redirect("/auth/login");
  const id = String(formData.get("awardId") || "");
  const recipientName = String(formData.get("recipientName") || "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!recipientName) redirect(parentRecognitionPath + "?error=Enter%20a%20display%20name.");
  const updated = await db.parentRecognitionAward.updateMany({ where: { id, teacherId: { not: null }, revokedAt: null }, data: { recipientName } });
  if (!updated.count) redirect(parentRecognitionPath + "?error=Teacher%20certificate%20not%20found.");
  await refreshCertificatePortals();
  redirect(parentRecognitionPath + "?renamed=1");
 }
 async function remove(formData: FormData) {
  "use server";
  const current = await getCurrentSession();
  if (!current || !canAwardWeeklyCertificates(current.user)) redirect("/auth/login");
  const id = String(formData.get("awardId") || "");
  const removed = await db.$transaction(async tx => {
   await tx.$queryRaw`SELECT id FROM ParentRecognitionAward WHERE id = ${id} FOR UPDATE`;
   const item = await tx.parentRecognitionAward.findFirst({ where: { id, awardedByUserId: current.user.id, revokedAt: null } });
   if (!item) return false;
   await tx.notification.deleteMany({ where: { href: `/parent-certificates/${item.certificateCode}` } });
   await tx.housePointLedger.deleteMany({ where: { sourceType: { in: ["PARENT_RECOGNITION_MUM_OF_WEEK", "TEACHER_WEEKLY_CERTIFICATE"] }, sourceId: item.id } });
   await tx.parentRecognitionAward.delete({ where: { id: item.id } });
   return true;
  });
  if (!removed) redirect(parentRecognitionPath + "?error=Award%20not%20found%20or%20not%20owned%20by%20you.");
  await refreshCertificatePortals();
  redirect(parentRecognitionPath + "?removed=1");
 }
 return <DashboardFrame title={communications?"Weekly parent and guardian certificates":"Live Points & Recognition"} subtitle="Celebrate the mums and guardians who support their families and our community." navItems={getTeacherNavItems()}><ActionToast message={params.awarded?"Certificate saved. Check its visibility in the history below.":params.removed?"Certificate removed.":params.renamed?"Certificate display name updated.":params.visibility==="published"?"Certificate published.":params.visibility==="private"?"Certificate saved as private.":params.error} tone={params.error?"error":"success"}/><TeacherRewardWorkspaceTabs communications={communications} active="parents" canAwardCertificates={true}/><TeacherMetricGrid metrics={[{label:"Eligible families",value:String(parents.length),hint:"Families linked to approved, enrolled learners."},{label:"Mum weekly bonus",value:"150 pts total",hint:"Shared equally across linked children with assigned Qabilas when public."},{label:"Reason",value:"Required",hint:"Printed on the certificate."},{label:"Print / PDF",value:"Included",hint:"Teacher and parent can download."}]}/>
 <TeacherSection eyebrow="Parent recognition" title="Award Mum or Guardian of the Week"><div className="mb-5 flex gap-4 rounded-[24px] border border-[#e9c6b6] bg-gradient-to-r from-[#fff2ea] to-[#fffaf5] p-5"><span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#703d55] text-[#ffd8b5]"><HeartHandshake className="h-7 w-7"/></span><div><p className="font-black text-[#38243a]">Honour the mums and guardians supporting Islamic learning.</p><p className="mt-1 text-sm leading-6 text-[#6d5c69]">Select a parent, guardian, or teacher, choose the recognition, and record a concise observed reason.</p></div></div><form action={award} className="grid gap-4 lg:grid-cols-2"><RecognitionWeekSelector currentWeek={currentRecognitionWeek()} currentMonth={pointDayKey().slice(0,7)} /><ParentCertificateTypePicker badges={MUM_CHARACTER_BADGES} parents={parents.map(person => ({id:person.id,name:[person.name,...person.children.map(child=>child.name)].join(" / ")}))} teachers={teachers.map(person => ({id:person.id,name:[person.user.firstName,person.user.lastName].filter(Boolean).join(" ").trim() || person.user.email}))}/><label className="grid gap-2 text-sm font-bold text-[#22304a] lg:col-span-2">Name shown on certificate<input name="recipientName" maxLength={80} className="rounded-2xl border border-[#d8e3ed] bg-white px-4 py-3 font-normal" placeholder="Optional display name"/><span className="text-xs font-normal text-[#7a8797]">Leave blank to use the account name.</span></label><label className="grid gap-2 text-sm font-bold text-[#22304a] lg:col-span-2">Short reason shown on dashboard and certificate<textarea name="evidence" required minLength={12} maxLength={240} rows={4} className="rounded-2xl border border-[#d8e3ed] px-4 py-3 font-normal" placeholder="Example: For consistently encouraging Islamic learning, supporting attendance, and helping other families with kindness."/><span className="text-xs font-normal text-[#7a8797]">Maximum 240 characters.</span></label><CertificatePublicField parent/><FormSubmitButton pendingLabel="Saving certificate..." className="w-fit rounded-full bg-[#703d55] px-6 py-3 text-sm font-bold text-white disabled:cursor-wait disabled:opacity-60">Save certificate</FormSubmitButton></form>{params.certificate?<a href={`/parent-certificates/${params.certificate}`} className="mt-5 inline-flex items-center gap-2 rounded-full border border-[#c68e76] px-5 py-3 text-sm font-bold text-[#703d55]"><Download className="h-4 w-4"/>Open, print or save certificate</a>:null}</TeacherSection>
 <details className="rounded-2xl border border-[#ead9df] bg-white p-5"><summary className="cursor-pointer font-bold text-[#38243a]">Parent and guardian roster ({parents.length})</summary><p className="mt-3 text-sm text-[#617184]">All parent accounts linked to approved, enrolled learners across every class. Select an account in the form above to create a certificate.</p><ul className="mt-4 grid gap-3 sm:grid-cols-2">{parents.map(parent=><li key={parent.id} className="rounded-xl border border-[#ead9df] p-3"><p className="font-bold">{parent.name}</p><p className="break-all text-sm text-[#617184]">{parent.email}</p><p className="mt-1 text-sm text-[#617184]">Children: {parent.children.map(child=>child.name).join(", ")}</p></li>)}</ul>{!parents.length?<p className="mt-3 text-sm text-[#617184]">No parent accounts are linked to eligible learners yet.</p>:null}</details>
 <HideWeeklyCertificates/><TeacherSection eyebrow="Teacher award history" title="Recent parent, guardian, and teacher certificates"><div className="grid gap-3">{[...recent].sort(newestRecognitionFirst).map((item)=><article key={item.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#ead9df] bg-[#fff9fb] p-4"><div><p className="font-black text-[#38243a]">{item.title} · {item.recipientName || [(item.teacher ?? item.parent)?.user.firstName,(item.teacher ?? item.parent)?.user.lastName].filter(Boolean).join(" ") || "Recipient"}</p><p className="mt-1 text-sm text-[#6d5c69]">{item.featuredWeek ? <span className="block font-semibold">Week: {recognitionWeekLabel(item.featuredWeek)}</span> : null}{item.evidence}</p><p className="mt-1 text-xs text-[#91828b]">{item.featuredWeek ? "Uploaded " : ""}{item.awardedAt.toLocaleDateString("en-GB")}</p></div><div className="flex flex-wrap gap-2"><CertificatePublicationControl id={item.id} isPublic={item.isPublic} parent/><a href={`/parent-certificates/${item.certificateCode}`} className="rounded-full border px-4 py-2 text-xs font-bold">Open / download</a>{item.teacherId?<details className="relative"><summary className="cursor-pointer rounded-full border px-4 py-2 text-xs font-bold">Edit certificate name</summary><form action={rename} className="absolute right-0 z-20 mt-2 w-72 rounded-2xl border bg-white p-4 shadow-xl"><input type="hidden" name="awardId" value={item.id}/><label className="grid gap-2 text-sm font-semibold">Name on certificate<input name="recipientName" required maxLength={80} defaultValue={item.recipientName ?? ""} className="rounded-xl border p-2 font-normal"/></label><FormSubmitButton pendingLabel="Saving..." className="mt-3 rounded-full bg-[#22304a] px-4 py-2 text-xs font-bold text-white">Save name</FormSubmitButton></form></details>:null}<details className="relative"><summary className="cursor-pointer list-none rounded-full border border-[#efb3b3] px-4 py-2 text-xs font-bold text-[#b24646]">Remove</summary><form action={remove} className="absolute right-0 z-20 mt-2 w-64 rounded-2xl border bg-white p-4 shadow-xl"><input type="hidden" name="awardId" value={item.id}/><p className="text-xs">Remove this test certificate?</p><button className="mt-3 inline-flex items-center gap-2 rounded-full bg-[#b24646] px-4 py-2 text-xs font-bold text-white"><Trash2 className="h-3.5 w-3.5"/>Yes, remove</button></form></details></div></article>)}{!recent.length?<p className="rounded-2xl bg-[#f8fafc] p-5 text-sm text-[#617184]">No parent or guardian certificates assigned yet.</p>:null}</div></TeacherSection></DashboardFrame>
}
