import { canonicalQabilaName, LEGACY_QABILA_NAMES, QABILA_NAMES, QABILA_PROFILES } from "./qabilas";
import "server-only";
import type { Prisma } from "@prisma/client";
import { certificateGroupName, weeklyCertificateTitle } from "./certificate-group-display";
import { validRecognitionWeek } from "./recognition-week";
import { certificateGroupSuffix } from "./weekly-certificate-recipients";
import { getWeeklyCertificateParents } from "@/lib/teacher/weekly-certificate-parents";
import { db } from "@/lib/db";
import { canAwardWeeklyCertificates, canManageWeeklyCertificates } from "@/lib/teacher/recognition-permissions";
import { sendRecognitionEarnedEmail, sendParentRecognitionEmail } from "@/lib/email/notifications";
import { mumCertificateShares } from "@/lib/community/mum-certificate-points";

// Notification.body uses MySQL's default Prisma String limit (191 characters).
// Preserve the full evidence on the certificate and in email; only shorten the
// notification preview. Array.from avoids splitting surrogate pairs.
export function certificateNotificationBody(evidence: string | null | undefined, description: string) {
  const value = evidence || description;
  const characters = Array.from(value);
  return characters.length <= 191 ? value : characters.slice(0, 190).join("").trimEnd() + "…";
}

export function certificatePublicationErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const known = [
    "You cannot manage weekly certificates.",
    "Weekly certificate not found.",
    "Assign every linked child to a Qabila before publishing this Mum certificate. Its 150 points cannot be shared yet.",
    "Assign every recipient to a Qabila before publishing this weekly certificate. Its 150 points cannot be credited yet.",
  ];
  return known.includes(message) ? message : "Certificate visibility could not be saved. Please try again.";
}

type EffectAward = { id: string; certificateCode: string; evidence: string | null; parentId?: string | null; teacherId?: string | null };

function certificateHref(award: EffectAward, parent: boolean) {
  return `${parent ? "/parent-certificates" : "/certificates"}/${award.certificateCode}`;
}
function certificatePointSources(parent: boolean) {
  return parent ? ["PARENT_RECOGNITION_MUM_OF_WEEK", "TEACHER_WEEKLY_CERTIFICATE"] : ["RECOGNITION_MUMIN_OF_WEEK"];
}
async function certificateNoticeWhere(tx: Prisma.TransactionClient, award: EffectAward, parent: boolean, includeLegacy = true): Promise<Prisma.NotificationWhereInput> {
  const legacyParent = includeLegacy && parent && award.parentId ? await tx.parentProfile.findUnique({ where: { id: award.parentId }, select: { userId: true } }) : null;
  return { OR: [
    { href: certificateHref(award, parent) },
    { href: `/badges/${award.certificateCode}` },
    ...(legacyParent && award.evidence ? [{ userId: legacyParent.userId, href: "/parent/rewards", body: { contains: award.evidence } }] : []),
    { href: { startsWith: `/teacher/recognition?award=${encodeURIComponent(award.id)}&` } },
    { AND: [{ href: { startsWith: "/admin/rewards?" } }, { href: { endsWith: `&award=${award.id}` } }] },
  ] };
}
async function removeCertificateEffects(tx: Prisma.TransactionClient, award: EffectAward, parent: boolean, includeLegacy = true) {
  await tx.housePointLedger.deleteMany({ where: { sourceType: { in: certificatePointSources(parent) }, sourceId: award.id } });
  await tx.notification.deleteMany({ where: await certificateNoticeWhere(tx, award, parent, includeLegacy) });
}

export function certificateManagementErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "code" in error && error.code === "P2002") return "A certificate already exists for this recipient and week.";
  const message = error instanceof Error ? error.message : "";
  const known = [
    "You cannot manage weekly certificates.",
    "Weekly certificate not found.",
    "Choose Mumin or Mumina artwork.",
    "Enter a reason of 12 to 240 characters.",
    "Enter a certificate name of 1 to 80 characters.",
    "Enter one name per recipient, separated by & (maximum 170 characters total).",
    "Keep the group name within 80 characters.",
    "Choose a valid current or past week starting on Monday.",
  ];
  return known.includes(message) ? message : "Certificate changes could not be saved. Please try again.";
}

type CertificateEdit = { userId: string; awardId: string; parent: boolean; recipientName: string; evidence: string; featuredWeek: string; certificateKind?: string; groupName?: string };

// Edit in place under the same row lock as publishing. Never recreate an award,
// change its recipients/visibility, or re-credit its existing Qabila allocation.
export async function editWeeklyCertificate(input: CertificateEdit) {
  const actor = await db.user.findUnique({ where: { id: input.userId } });
  if (!actor || !canManageWeeklyCertificates(actor)) throw new Error("You cannot manage weekly certificates.");
  const evidence = input.evidence.trim();
  const recipientName = input.recipientName.trim().replace(/\s+/g, " ");
  if (evidence.length < 12 || evidence.length > 240) throw new Error("Enter a reason of 12 to 240 characters.");
  if (input.certificateKind && input.certificateKind !== "boy" && input.certificateKind !== "girl") throw new Error("Choose Mumin or Mumina artwork.");
  return db.$transaction(async tx => {
    if (input.parent) {
      await tx.$queryRaw`SELECT id FROM ParentRecognitionAward WHERE id = ${input.awardId} FOR UPDATE`;
      const award = await tx.parentRecognitionAward.findUnique({ where: { id: input.awardId } });
      if (!award || award.revokedAt) throw new Error("Weekly certificate not found.");
      if (!recipientName || recipientName.length > 80) throw new Error("Enter a certificate name of 1 to 80 characters.");
      const featuredWeek = input.featuredWeek || null;
      if (featuredWeek !== award.featuredWeek && !validRecognitionWeek(featuredWeek)) throw new Error("Choose a valid current or past week starting on Monday.");
      const sourceId = featuredWeek !== award.featuredWeek ? `${award.awardedByUserId}:${award.badgeKey}:${featuredWeek}` : award.sourceId;
      const updated = await tx.parentRecognitionAward.update({ where: { id: award.id }, data: { recipientName, evidence, featuredWeek, sourceId } });
      if (award.isPublic) {
        await tx.notification.updateMany({ where: { href: certificateHref(award, true) }, data: { title: `${updated.title} certificate published!`, body: certificateNotificationBody(evidence, updated.description) } });
        if (award.teacherId && recipientName !== award.recipientName) await tx.housePointLedger.updateMany({ where: { sourceId: award.id, sourceType: "TEACHER_WEEKLY_CERTIFICATE" }, data: { reason: certificateNotificationBody(`${updated.title}: ${recipientName}`, updated.title) } });
      }
      return updated;
    }

    await tx.$queryRaw`SELECT id FROM RecognitionAward WHERE id = ${input.awardId} FOR UPDATE`;
    const award = await tx.recognitionAward.findUnique({ where: { id: input.awardId }, include: { additionalRecipients: true } });
    if (!award || award.revokedAt || award.badgeKey !== "MUMIN_OF_WEEK") throw new Error("Weekly certificate not found.");
    const recipientIds = [award.studentId, ...(award.secondStudentId ? [award.secondStudentId] : []), ...award.additionalRecipients.map(recipient => recipient.studentId)];
    const shared = recipientIds.length > 1;
    const names = recipientName.split(/\s*&\s*/);
    if (shared && (names.length !== recipientIds.length || names.some(name => !name || name.length > 80) || recipientName.length > 170)) throw new Error("Enter one name per recipient, separated by & (maximum 170 characters total).");
    if (!shared && (!recipientName || recipientName.length > 80)) throw new Error("Enter a certificate name of 1 to 80 characters.");
    const featuredWeek = input.featuredWeek || null;
    if (featuredWeek !== award.featuredWeek && !validRecognitionWeek(featuredWeek)) throw new Error("Choose a valid current or past week starting on Monday.");
    const certificateKind = input.certificateKind || award.certificateKind;
    const title = (input.certificateKind || shared) ? weeklyCertificateTitle(certificateKind, recipientIds.length) : award.title;
    const groupName = shared ? certificateGroupName(input.groupName ?? award.groupName ?? "") : null;
    const sourceId = featuredWeek !== award.featuredWeek && award.sourceType === "WEEKLY_NOMINATION" && award.awardedByUserId
      ? `${award.awardedByUserId}:${award.badgeKey}:${featuredWeek}${certificateGroupSuffix(recipientIds)}` : award.sourceId;
    const updated = await tx.recognitionAward.update({ where: { id: award.id }, data: { recipientName, groupName, evidence, featuredWeek, sourceId, certificateKind, title } });
    if (award.isPublic) {
      await tx.notification.updateMany({ where: { href: { in: [certificateHref(award, false), `/badges/${award.certificateCode}`] } }, data: { title: `${title} certificate published!`, body: certificateNotificationBody(evidence, award.description) } });
      await tx.housePointLedger.updateMany({ where: { sourceId: award.id, sourceType: "RECOGNITION_MUMIN_OF_WEEK" }, data: { reason: certificateNotificationBody(`${title}: ${evidence}`, title) } });
    }
    return updated;
  });
}

// Permanent deletion requires an authorised certificate manager, and reverses
// only the deleted certificate's own public effects in the same transaction.
// Generic legacy notices without a certificate link are not reliably attributable.
export async function deleteWeeklyCertificate(input: { userId: string; awardId: string; parent: boolean }) {
  const actor = await db.user.findUnique({ where: { id: input.userId } });
  if (!actor || !canManageWeeklyCertificates(actor)) throw new Error("You cannot manage weekly certificates.");
  await db.$transaction(async tx => {
    if (input.parent) {
      await tx.$queryRaw`SELECT id FROM ParentRecognitionAward WHERE id = ${input.awardId} FOR UPDATE`;
      const award = await tx.parentRecognitionAward.findUnique({ where: { id: input.awardId } });
      if (!award || award.revokedAt) throw new Error("Weekly certificate not found.");
      await removeCertificateEffects(tx, award, true, false);
      await tx.parentRecognitionAward.delete({ where: { id: award.id } });
    } else {
      await tx.$queryRaw`SELECT id FROM RecognitionAward WHERE id = ${input.awardId} FOR UPDATE`;
      const award = await tx.recognitionAward.findUnique({ where: { id: input.awardId } });
      if (!award || award.revokedAt || award.badgeKey !== "MUMIN_OF_WEEK") throw new Error("Weekly certificate not found.");
      await removeCertificateEffects(tx, award, false, false);
      await tx.recognitionAward.delete({ where: { id: award.id } });
    }
  });
}

// A single switch controls family visibility, notifications and the Qabila credit.
// Lock the award so concurrent publish requests cannot duplicate notifications.
export async function setCertificatePublication(input: { userId: string; awardId: string; parent: boolean; isPublic: boolean }) {
  const actor = await db.user.findUnique({ where: { id: input.userId } });
  if (!actor || !canAwardWeeklyCertificates(actor)) throw new Error("You cannot manage weekly certificates.");
  const eligibleFamilies = input.parent && input.isPublic ? await getWeeklyCertificateParents(actor) : [];
  const result = await db.$transaction(async (tx) => {
    if (input.parent) await tx.$queryRaw`SELECT id FROM ParentRecognitionAward WHERE id = ${input.awardId} FOR UPDATE`;
    else await tx.$queryRaw`SELECT id FROM RecognitionAward WHERE id = ${input.awardId} FOR UPDATE`;
    const award = input.parent
      ? await tx.parentRecognitionAward.findUnique({ where: { id: input.awardId } })
      : await tx.recognitionAward.findUnique({ where: { id: input.awardId }, include: { additionalRecipients: true } });
    if (!award || award.revokedAt || (!input.parent && award.badgeKey !== "MUMIN_OF_WEEK")) throw new Error("Weekly certificate not found.");
    const href = `${input.parent ? "/parent-certificates" : "/certificates"}/${award.certificateCode}`;
    const teacherId = "teacherId" in award ? award.teacherId : null;
    const sourceType = teacherId ? "TEACHER_WEEKLY_CERTIFICATE" : input.parent ? "PARENT_RECOGNITION_MUM_OF_WEEK" : "RECOGNITION_MUMIN_OF_WEEK";
    const changed = award.isPublic !== input.isPublic;
    if (input.parent) await tx.parentRecognitionAward.update({ where: { id: award.id }, data: { isPublic: input.isPublic } });
    else await tx.recognitionAward.update({ where: { id: award.id }, data: { isPublic: input.isPublic } });
    if (!input.isPublic) {
      await removeCertificateEffects(tx, award, input.parent);
      return { changed, award, recipients: [], href };
    }
    const parent = "parentId" in award && award.parentId ? await tx.parentProfile.findUnique({ where: { id: award.parentId }, include: { user: true } }) : null;
    const teacher = teacherId ? await tx.teacherProfile.findUnique({ where: { id: teacherId }, include: { user: true } }) : null;
    const family = parent ? eligibleFamilies.find(candidate => candidate.id === parent.id) : null;
    const familyStudents = parent && family ? await tx.studentProfile.findMany({ where: { id: { in: family.children.map(child => child.id) } }, include: { houseMembership: true } }) : [];
    const links = familyStudents.map(student => ({ studentId: student.id, student }));
    const studentId = "studentId" in award ? award.studentId : undefined;
    const student = studentId ? await tx.studentProfile.findUnique({ where: { id: studentId }, include: { user: true, houseMembership: true, parents: { include: { parent: { include: { user: true } } } } } }) : null;
    const secondStudent = "secondStudentId" in award && award.secondStudentId ? await tx.studentProfile.findUnique({ where: { id: award.secondStudentId }, include: { user: true, houseMembership: true, parents: { include: { parent: { include: { user: true } } } } } }) : null;
    const extraIds = "additionalRecipients" in award ? award.additionalRecipients.map(recipient => recipient.studentId) : [];
    const extraStudents = extraIds.length ? await tx.studentProfile.findMany({ where: { id: { in: extraIds } }, include: { user: true, houseMembership: true, parents: { include: { parent: { include: { user: true } } } } } }) : [];
    const students = [...new Map([student, secondStudent, ...extraStudents].filter((child): child is NonNullable<typeof student> => child !== null).map(child => [child.id, child])).values()];
    const childShares = new Map(mumCertificateShares(students.map(student => ({ studentId: student.id, student }))).map(share => [share.studentId, share.points]));
    if (teacher) {
      const rooms = await tx.communityRoom.findMany({
        where: { type: "PROJECT_TEAM", isActive: true, title: { in: [...QABILA_NAMES, ...LEGACY_QABILA_NAMES] }, supervisors: { some: { userId: teacher.userId } } },
        select: { title: true },
      });
      const qabilas = [...new Set(rooms.flatMap(room => canonicalQabilaName(room.title) ?? []))];
      const qabila = qabilas.length === 1 ? qabilas[0] : null;
      const members = qabila ? await tx.houseMembership.findMany({
        where: { qabilaGroup: { in: [qabila, ...QABILA_PROFILES[qabila].legacyNames] }, student: { user: { status: "ACTIVE" } } },
        select: { studentId: true, houseId: true, qabilaGroup: true },
      }) : [];
      const shares = mumCertificateShares(members.map(membership => ({ studentId: membership.studentId, student: { houseMembership: membership } })));
      await tx.housePointLedger.deleteMany({ where: { sourceType, sourceId: award.id } });
      if (shares.length) await tx.housePointLedger.createMany({ data: shares.filter(share => share.points > 0).map(share => ({
        ...share, sourceType, sourceId: award.id, awardedAt: award.awardedAt,
        reason: `${award.title}: ${award.recipientName || teacher.user.firstName} (${qabila})`.slice(0, 191),
      })) });
    } else if (parent && award.badgeKey === "MUM_OF_WEEK") {
      const shares = mumCertificateShares(links);
      if (!family || !links.length || links.length !== family.children.length || links.some(link => !canonicalQabilaName(link.student.houseMembership?.qabilaGroup))) throw new Error("Assign every linked child to a Qabila before publishing this Mum certificate. Its 150 points cannot be shared yet.");
      await tx.housePointLedger.deleteMany({ where: { sourceType, sourceId: award.id } });
      await tx.housePointLedger.createMany({ data: shares.filter(share => share.points > 0).map(share => ({ ...share,
        id: `mum-share-${award.id}-${share.studentId}`, sourceType, sourceId: award.id,
        reason: `${award.title}: family bonus share (${share.points}/150 points)`.slice(0, 191), awardedAt: award.awardedAt,
      })) });
      await tx.parentRecognitionAward.update({ where: { id: award.id }, data: { pointsStudentId: null } });
    } else if (!input.parent) {
      if (extraStudents.length !== extraIds.length || !student || ("secondStudentId" in award && award.secondStudentId && !secondStudent) || students.some(child => !canonicalQabilaName(child.houseMembership?.qabilaGroup))) throw new Error("Assign every recipient to a Qabila before publishing this weekly certificate. Its 150 points cannot be credited yet.");
      // Replace all shares under the award lock, so retries and hiding stay safe.
      await tx.housePointLedger.deleteMany({ where: { sourceType, sourceId: award.id } });
      await tx.housePointLedger.createMany({ data: students.map(child => ({ studentId: child.id, houseId: child.houseMembership!.houseId, sourceType, sourceId: award.id, points: childShares.get(child.id) ?? 0, reason: `${award.title}: ${award.evidence || "Weekly recognition"}`.slice(0, 191), awardedAt: award.awardedAt })) });
    }
    const recipient = teacher ?? parent;
    const recipientList = recipient ? [{ userId: recipient.userId, email: recipient.user.email, name: award.recipientName || recipient.user.firstName, pointsBonus: parent ? 150 : 0 }]
      : students.flatMap(child => {
        const pointsBonus = childShares.get(child.id) ?? 0;
        return [{ userId: child.userId, email: child.user.email, name: child.displayName || child.user.firstName, pointsBonus }, ...child.parents.map(link => ({ userId: link.parent.userId, email: link.parent.user.email, name: link.parent.user.firstName, pointsBonus }))];
      });
    const recipientMap = new Map<string, (typeof recipientList)[number]>();
    for (const recipient of recipientList) {
      const existing = recipientMap.get(recipient.userId);
      recipientMap.set(recipient.userId, existing ? { ...existing, pointsBonus: existing.pointsBonus + recipient.pointsBonus } : recipient);
    }
    const recipients = [...recipientMap.values()];
    if (changed && recipients.length) await tx.notification.createMany({ data: recipients.map(recipient => ({ userId: recipient.userId, title: `${award.title} certificate published!`, body: certificateNotificationBody(award.evidence, award.description), href })) });
    return { changed, award, recipients, href };
  });
  if (input.isPublic && result.changed) await Promise.allSettled(result.recipients.filter(recipient => !recipient.email.toLowerCase().endsWith("@genmumin.local")).map(recipient => input.parent
    ? sendParentRecognitionEmail({ toEmail: recipient.email, recipientName: recipient.name, badgeTitle: result.award.title, evidence: result.award.evidence || result.award.description, certificatePath: result.href })
    : sendRecognitionEarnedEmail({ toEmail: recipient.email, recipientName: recipient.name, studentName: result.award.recipientName || result.recipients[0]?.name || "Student", badgeTitle: result.award.title, evidence: result.award.evidence || result.award.description, awardKind: "certificate", pointsBonus: recipient.pointsBonus, rewardsPath: result.href })));
  return result.award;
}

export async function hideAllWeeklyCertificates(userId: string) {
  const actor = await db.user.findUnique({ where: { id: userId } });
  if (!actor || !canAwardWeeklyCertificates(actor)) throw new Error("You cannot manage weekly certificates.");
  const [students, parents] = await Promise.all([
    db.recognitionAward.findMany({ where: { badgeKey: "MUMIN_OF_WEEK", isPublic: true, revokedAt: null }, select: { id: true } }),
    db.parentRecognitionAward.findMany({ where: { isPublic: true, revokedAt: null }, select: { id: true } }),
  ]);
  for (const award of students) await setCertificatePublication({ userId, awardId: award.id, parent: false, isPublic: false });
  for (const award of parents) await setCertificatePublication({ userId, awardId: award.id, parent: true, isPublic: false });
}


