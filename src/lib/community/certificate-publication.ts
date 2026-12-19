import { canonicalQabilaName, LEGACY_QABILA_NAMES, QABILA_NAMES, QABILA_PROFILES } from "./qabilas";
import "server-only";
import { getWeeklyCertificateParents } from "@/lib/teacher/weekly-certificate-parents";
import { db } from "@/lib/db";
import { canAwardWeeklyCertificates } from "@/lib/teacher/recognition-permissions";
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
      const legacyParent = "parentId" in award && award.parentId ? await tx.parentProfile.findUnique({ where: { id: award.parentId }, select: { userId: true } }) : null;
      await tx.housePointLedger.deleteMany({ where: { sourceType: input.parent ? { in: ["PARENT_RECOGNITION_MUM_OF_WEEK", "TEACHER_WEEKLY_CERTIFICATE"] } : sourceType, sourceId: award.id } });
      await tx.notification.deleteMany({ where: { OR: [{ href }, { href: `/badges/${award.certificateCode}` }, ...(legacyParent && award.evidence ? [{ userId: legacyParent.userId, href: "/parent/rewards", body: { contains: award.evidence } }] : []), { href: { startsWith: `/teacher/recognition?award=${encodeURIComponent(award.id)}&` } }] } });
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
